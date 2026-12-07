/**
 * Client-side runtime mod & isolated save shim for Monkey Mart (Infinite Money).
 * Reuses the exact upstream Monkey Mart Defold/WASM files without modifying the
 * original game entry or touching the player's normal Monkey Mart save.
 */
export const MONKEY_MART_MOD_SCRIPT = `
(function () {
  if (window.__vesperMonkeyMartMod) return;
  window.__vesperMonkeyMartMod = true;

  var MOD_DB_SUFFIX = "_vesper_mm_mod";
  var DEFAULT_INF = 999999999;
  var AUTO_KEY = "vesper.mm_mod.autoBoost.v1";
  var CURRENCY_KEY_RE = /(?:^|_)(?:money|coins?|cash|gold|bucks|dollars?|currency|balance|wallet|gems?|diamonds?)(?:$|_)/i;
  var autoBoost = true;
  try {
    var savedAuto = localStorage.getItem(AUTO_KEY);
    if (savedAuto === "0") autoBoost = false;
  } catch (_) {}

  var trackedMemories = [];
  var discoveredSaves = Object.create(null); // path -> { dbName, storeName, key, format, entries, record }
  var scanCandidates = null; // { mode: 'f64' | 'i32', memIndex: number, offsets: Uint32Array }[]
  var lockedTargets = []; // { memIndex: number, mode: 'f64' | 'i32', index: number, value: number }
  var lockTimer = null;
  var lockEnabled = false;
  var activePanelTab = "live";
  var panelOpen = false;
  var statusNote = "Ready · Isolated save active";

  function registerMemory(mem) {
    if (!mem || !(mem instanceof WebAssembly.Memory)) return;
    if (trackedMemories.indexOf(mem) === -1) {
      trackedMemories.push(mem);
    }
  }

  // 1. Hook WebAssembly.Memory & instantiate to capture MonkeyMart.wasm linear memory
  try {
    var OrigMemory = WebAssembly.Memory;
    var PatchedMemory = function Memory(descriptor) {
      var mem = new OrigMemory(descriptor);
      registerMemory(mem);
      return mem;
    };
    PatchedMemory.prototype = OrigMemory.prototype;
    Object.setPrototypeOf(PatchedMemory, OrigMemory);
    WebAssembly.Memory = PatchedMemory;
  } catch (_) {}

  function inspectImportsAndExports(imports, instance) {
    try {
      if (imports && typeof imports === "object") {
        Object.keys(imports).forEach(function (ns) {
          var mod = imports[ns];
          if (mod && typeof mod === "object") {
            Object.keys(mod).forEach(function (k) {
              if (mod[k] instanceof WebAssembly.Memory) registerMemory(mod[k]);
            });
          }
        });
      }
      if (instance && instance.exports) {
        Object.keys(instance.exports).forEach(function (k) {
          if (instance.exports[k] instanceof WebAssembly.Memory) {
            registerMemory(instance.exports[k]);
          }
        });
      }
    } catch (_) {}
  }

  try {
    var origInstantiate = WebAssembly.instantiate;
    WebAssembly.instantiate = function (src, imports) {
      return origInstantiate.call(this, src, imports).then(function (res) {
        var inst = res && res.instance ? res.instance : res;
        inspectImportsAndExports(imports, inst);
        return res;
      });
    };
  } catch (_) {}

  try {
    if (typeof WebAssembly.instantiateStreaming === "function") {
      var origInstantiateStreaming = WebAssembly.instantiateStreaming;
      WebAssembly.instantiateStreaming = function (src, imports) {
        return origInstantiateStreaming.call(this, src, imports).then(function (res) {
          inspectImportsAndExports(imports, res && res.instance);
          return res;
        });
      };
    }
  } catch (_) {}

  // Also grab Emscripten's Module.wasmMemory if exposed later
  function discoverEmscriptenMemory() {
    try {
      var m = window.Module;
      if (m) {
        if (m.wasmMemory instanceof WebAssembly.Memory) registerMemory(m.wasmMemory);
        if (m.asm && m.asm.memory instanceof WebAssembly.Memory) registerMemory(m.asm.memory);
        if (m.HEAPF64 && m.HEAPF64.buffer && trackedMemories.length === 0) {
          trackedMemories.push({
            get buffer() {
              return window.Module && window.Module.HEAPF64 ? window.Module.HEAPF64.buffer : null;
            }
          });
        }
      }
    } catch (_) {}
  }

  // 2. Defold HDTB binary table parser (matches defold engine/script/src/script_table.cpp)
  var HDTB_MAGIC = 0x42544448; // "HDTB" little-endian
  var LUA_TNIL = 0;
  var LUA_TBOOLEAN = 1;
  var LUA_TNUMBER = 3;
  var LUA_TSTRING = 4;
  var LUA_TTABLE = 5;
  var LUA_TUSERDATA = 7;
  var LUA_TNEGATIVENUMBER = 64;
  var LUA_THASH = 65;

  function align4(offset) {
    return (offset + 3) & ~3;
  }

  function decodeUtf8(u8, start, end) {
    try {
      return new TextDecoder("utf-8").decode(u8.subarray(start, end));
    } catch (_) {
      var s = "";
      for (var i = start; i < end; i++) s += String.fromCharCode(u8[i]);
      return s;
    }
  }

  function parseDefoldHdtb(u8) {
    if (!u8 || u8.byteLength < 12) return null;
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (dv.getUint32(0, true) !== HDTB_MAGIC) return null;
    var version = dv.getUint32(4, true);
    if (version < 1 || version > 8) return null;

    var len = u8.byteLength;
    var entries = [];
    var failed = false;

    function readMsb(pos) {
      var val = 0;
      var shift = 0;
      while (pos < len && shift < 35) {
        var b = u8[pos++];
        val |= (b & 0x7f) << shift;
        if ((b & 0x80) === 0) return { val: val >>> 0, pos: pos };
        shift += 7;
      }
      failed = true;
      return { val: 0, pos: len };
    }

    function readString(pos) {
      if (version <= 1) {
        var end = pos;
        while (end < len && u8[end] !== 0) end++;
        if (end >= len) { failed = true; return { str: "", pos: len }; }
        return { str: decodeUtf8(u8, pos, end), pos: end + 1 };
      }
      if (pos + 4 > len) { failed = true; return { str: "", pos: len }; }
      var slen = dv.getUint32(pos, true);
      pos += 4;
      if (pos + slen > len) { failed = true; return { str: "", pos: len }; }
      return { str: decodeUtf8(u8, pos, pos + slen), pos: pos + slen };
    }

    function readTable(pos, prefix, depth) {
      if (failed || depth > 12) { failed = true; return len; }
      var count = 0;
      if (version <= 3) {
        if (pos + 2 > len) { failed = true; return len; }
        count = dv.getUint16(pos, true);
        pos += 2;
      } else {
        if (pos + 4 > len) { failed = true; return len; }
        count = dv.getUint32(pos, true);
        pos += 4;
      }
      if (count > 50000) { failed = true; return len; }

      for (var i = 0; i < count; i++) {
        if (pos + 2 > len) { failed = true; return len; }
        var keyType = u8[pos++];
        var valType = u8[pos++];
        var keyLabel = "";

        if (keyType === LUA_TSTRING) {
          var ks = readString(pos);
          keyLabel = ks.str;
          pos = ks.pos;
        } else if (keyType === LUA_TNUMBER) {
          var kn = readMsb(pos);
          keyLabel = String(kn.val);
          pos = kn.pos;
        } else if (keyType === LUA_TNEGATIVENUMBER) {
          if (pos + 4 > len) { failed = true; return len; }
          keyLabel = String(dv.getInt32(pos, true));
          pos += 4;
        } else if (keyType === LUA_THASH) {
          pos = align4(pos);
          if (pos + 8 > len) { failed = true; return len; }
          keyLabel = "#hash";
          pos += 8;
        } else {
          failed = true;
          return len;
        }

        if (failed) return len;
        var fullPath = prefix ? prefix + "." + keyLabel : keyLabel;

        if (valType === LUA_TNIL) {
          // 0 bytes
        } else if (valType === LUA_TBOOLEAN) {
          if (pos + 1 > len) { failed = true; return len; }
          pos += 1;
        } else if (valType === LUA_TNUMBER) {
          pos = align4(pos);
          if (pos + 8 > len) { failed = true; return len; }
          var numVal = dv.getFloat64(pos, true);
          if (Number.isFinite(numVal)) {
            entries.push({
              key: keyLabel,
              path: fullPath,
              offset: pos,
              value: numVal,
              isCurrency: CURRENCY_KEY_RE.test(keyLabel) || CURRENCY_KEY_RE.test(fullPath)
            });
          }
          pos += 8;
        } else if (valType === LUA_TSTRING) {
          var vs = readString(pos);
          pos = vs.pos;
        } else if (valType === LUA_TTABLE) {
          pos = readTable(pos, fullPath, depth + 1);
        } else if (valType === LUA_TUSERDATA) {
          // Subtypes in Defold script_table.cpp vary (vec3=12, vec4/quat=16, mat4=64, hash=8, url=32)
          if (pos + 1 > len) { failed = true; return len; }
          var sub = u8[pos++];
          pos = align4(pos);
          if (sub === 0) pos += 12;      // Vector3
          else if (sub === 1) pos += 16; // Vector4
          else if (sub === 2) pos += 16; // Quat
          else if (sub === 3) pos += 64; // Matrix4
          else if (sub === 4) pos += 8;  // Hash
          else if (sub === 5) pos += 32; // URL
          else { failed = true; return len; }
        } else {
          failed = true;
          return len;
        }
      }
      return pos;
    }

    readTable(8, "", 0);
    // Even if a trailing unknown userdata appeared, entries parsed before it are exact in-place offsets!
    return entries.length > 0 ? entries : null;
  }

  function tryParseJsonSave(u8) {
    if (!u8 || u8.byteLength < 2 || u8.byteLength > 2000000) return null;
    // Quick check for leading '{'
    var first = 0;
    while (first < u8.byteLength && (u8[first] === 32 || u8[first] === 9 || u8[first] === 10 || u8[first] === 13)) first++;
    if (u8[first] !== 123) return null;
    try {
      var text = decodeUtf8(u8, 0, u8.byteLength);
      var obj = JSON.parse(text);
      if (!obj || typeof obj !== "object") return null;
      var entries = [];
      function walk(node, prefix, depth) {
        if (!node || typeof node !== "object" || depth > 8) return;
        Object.keys(node).forEach(function (k) {
          var v = node[k];
          var p = prefix ? prefix + "." + k : k;
          if (typeof v === "number" && Number.isFinite(v)) {
            entries.push({
              key: k,
              path: p,
              value: v,
              isCurrency: CURRENCY_KEY_RE.test(k) || CURRENCY_KEY_RE.test(p)
            });
          } else if (v && typeof v === "object") {
            walk(v, p, depth + 1);
          }
        });
      }
      walk(obj, "", 0);
      return entries.length > 0 ? { obj: obj, entries: entries } : null;
    } catch (_) {
      return null;
    }
  }

  function setJsonPath(obj, pathStr, val) {
    var parts = pathStr.split(".");
    var cur = obj;
    for (var i = 0; i < parts.length - 1; i++) {
      if (!cur || typeof cur !== "object") return false;
      cur = cur[parts[i]];
    }
    if (cur && typeof cur === "object") {
      cur[parts[parts.length - 1]] = val;
      return true;
    }
    return false;
  }

  function cloneBytes(contents) {
    if (contents instanceof Uint8Array) return new Uint8Array(contents);
    if (contents instanceof Int8Array) return new Uint8Array(contents.buffer.slice(contents.byteOffset, contents.byteOffset + contents.byteLength));
    return null;
  }

  function processSaveRecord(dbName, storeName, key, record, allowAutoPatch) {
    if (!record || typeof record !== "object" || !record.contents) return record;
    var u8 = cloneBytes(record.contents);
    if (!u8 || u8.byteLength < 4) return record;

    var keyStr = String(key || "");
    if (/liveupdate/i.test(keyStr)) return record;

    var hdtbEntries = parseDefoldHdtb(u8);
    if (hdtbEntries) {
      var patched = false;
      if (allowAutoPatch && autoBoost) {
        var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
        hdtbEntries.forEach(function (ent) {
          if (ent.isCurrency && ent.value < DEFAULT_INF) {
            dv.setFloat64(ent.offset, DEFAULT_INF, true);
            ent.value = DEFAULT_INF;
            patched = true;
          }
        });
      }
      discoveredSaves[keyStr] = {
        dbName: dbName,
        storeName: storeName,
        key: key,
        format: "hdtb",
        bytes: u8,
        entries: hdtbEntries,
        timestamp: record.timestamp,
        mode: record.mode
      };
      if (patched) {
        saveBoostReady = true;
        statusNote = "Save boosted to 999M! Tap Reload above to apply.";
        renderPanel();
        return Object.assign({}, record, {
          contents: record.contents instanceof Int8Array ? new Int8Array(u8.buffer) : u8
        });
      }
      renderPanel();
      return record;
    }

    var jsonParsed = tryParseJsonSave(u8);
    if (jsonParsed) {
      var jPatched = false;
      if (allowAutoPatch && autoBoost) {
        jsonParsed.entries.forEach(function (ent) {
          if (ent.isCurrency && ent.value < DEFAULT_INF) {
            setJsonPath(jsonParsed.obj, ent.path, DEFAULT_INF);
            ent.value = DEFAULT_INF;
            jPatched = true;
          }
        });
      }
      var nextBytes = jPatched ? new TextEncoder().encode(JSON.stringify(jsonParsed.obj)) : u8;
      discoveredSaves[keyStr] = {
        dbName: dbName,
        storeName: storeName,
        key: key,
        format: "json",
        bytes: nextBytes,
        jsonObj: jsonParsed.obj,
        entries: jsonParsed.entries,
        timestamp: record.timestamp,
        mode: record.mode
      };
      if (jPatched) {
        saveBoostReady = true;
        statusNote = "Save boosted to 999M! Tap Reload above to apply.";
        renderPanel();
        return Object.assign({}, record, {
          contents: record.contents instanceof Int8Array ? new Int8Array(nextBytes.buffer) : nextBytes
        });
      }
      renderPanel();
    }

    return record;
  }

  // 3. Isolate IndexedDB so Monkey Mart Modded NEVER touches normal Monkey Mart saves
  var origIdbOpen = window.indexedDB && window.indexedDB.open ? window.indexedDB.open.bind(window.indexedDB) : null;
  var origIdbDelete = window.indexedDB && window.indexedDB.deleteDatabase ? window.indexedDB.deleteDatabase.bind(window.indexedDB) : null;
  var activeModDbNames = Object.create(null);

  function toModDbName(name) {
    var s = String(name || "");
    if (!s) return s;
    if (s.indexOf(MOD_DB_SUFFIX) !== -1) return s;
    return s + MOD_DB_SUFFIX;
  }

  if (origIdbOpen) {
    window.indexedDB.open = function (name, version) {
      var modName = toModDbName(name);
      activeModDbNames[modName] = true;
      return arguments.length >= 2 ? origIdbOpen(modName, version) : origIdbOpen(modName);
    };
  }
  if (origIdbDelete) {
    window.indexedDB.deleteDatabase = function (name) {
      return origIdbDelete(toModDbName(name));
    };
  }

  // Intercept IDBObjectStore.put to observe & auto-boost Defold IDBFS saves
  try {
    var origPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      try {
        var dbName = this.transaction && this.transaction.db ? this.transaction.db.name : "";
        if (this.name === "FILE_DATA" && dbName.indexOf(MOD_DB_SUFFIX) !== -1) {
          value = processSaveRecord(dbName, this.name, key, value, true);
        }
      } catch (_) {}
      return arguments.length >= 2 ? origPut.call(this, value, key) : origPut.call(this, value);
    };
  } catch (_) {}

  function writePatchedSaveToIdb(saveInfo, reloadAfter) {
    if (!origIdbOpen || !saveInfo) return;
    var req = origIdbOpen(saveInfo.dbName);
    req.onsuccess = function () {
      var db = req.result;
      try {
        var tx = db.transaction([saveInfo.storeName], "readwrite");
        var store = tx.objectStore(saveInfo.storeName);
        var bytesToWrite =
          saveInfo.format === "json" && saveInfo.jsonObj
            ? new TextEncoder().encode(JSON.stringify(saveInfo.jsonObj))
            : new Uint8Array(saveInfo.bytes);
        var rec = {
          timestamp: new Date(),
          mode: saveInfo.mode || 33206,
          contents: new Int8Array(bytesToWrite.buffer.slice(0))
        };
        store.put(rec, saveInfo.key);
        tx.oncomplete = function () {
          db.close();
          statusNote = reloadAfter ? "Saved! Reloading game..." : "Save updated!";
          renderPanel();
          if (reloadAfter) {
            setTimeout(function () { window.location.reload(); }, 180);
          }
        };
        tx.onerror = function () {
          db.close();
          statusNote = "Could not write save to IndexedDB.";
          renderPanel();
        };
      } catch (err) {
        db.close();
        statusNote = "Save write failed.";
        renderPanel();
      }
    };
  }

  function scanExistingIdbSaves() {
    if (!origIdbOpen) return;
    var names = Object.keys(activeModDbNames);
    if (names.indexOf("/data" + MOD_DB_SUFFIX) === -1) {
      names.push("/data" + MOD_DB_SUFFIX);
    }
    names.forEach(function (dbName) {
      try {
        var req = origIdbOpen(dbName);
        req.onsuccess = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains("FILE_DATA")) { db.close(); return; }
          var tx = db.transaction(["FILE_DATA"], "readonly");
          var store = tx.objectStore("FILE_DATA");
          var curReq = store.openCursor();
          curReq.onsuccess = function (ev) {
            var cursor = ev.target.result;
            if (cursor) {
              processSaveRecord(dbName, "FILE_DATA", cursor.key, cursor.value, false);
              cursor.continue();
            } else {
              db.close();
              renderPanel();
            }
          };
          curReq.onerror = function () { db.close(); };
        };
      } catch (_) {}
    });
  }

  var saveBoostReady = false;

  // 4. Live WASM Memory Scanner & Locker
  // Uses Uint32Array pair matching so we catch BOTH 8-byte-aligned AND 4-byte-unaligned
  // IEEE-754 Float64 doubles (Defold Lua lua_Number inside WASM32 structs/tables).
  var MAX_CANDIDATES = 120000;
  var scratchBuf = new ArrayBuffer(8);
  var scratchF64 = new Float64Array(scratchBuf);
  var scratchF32 = new Float32Array(scratchBuf);
  var scratchU32 = new Uint32Array(scratchBuf);

  function encodeF64Pair(num) {
    scratchF64[0] = num;
    return [scratchU32[0], scratchU32[1]];
  }

  function encodeF32Word(num) {
    scratchF32[0] = num;
    return scratchU32[0];
  }

  function runMemoryScan(targetVal, isNext) {
    discoverEmscriptenMemory();
    if (trackedMemories.length === 0) {
      statusNote = "Game still loading — wait a second and try again.";
      renderPanel();
      return;
    }
    var trimmed = String(targetVal == null ? "" : targetVal).trim();
    if (!trimmed) {
      statusNote = "Type the exact money shown in the top-left first.";
      renderPanel();
      return;
    }
    var num = Number(trimmed);
    if (!Number.isFinite(num)) {
      statusNote = "Enter a valid number (e.g. 215).";
      renderPanel();
      return;
    }

    var pair = encodeF64Pair(num);
    var lo = pair[0];
    var hi = pair[1];
    var f32Word = encodeF32Word(num);
    var isInt = Math.floor(num) === num && num >= -2147483648 && num <= 2147483647;
    var nextGroups = [];
    var total = 0;

    if (!isNext || !scanCandidates) {
      // Pass 1: 4-byte aligned IEEE-754 Float64 (catches 100% of Defold Lua numbers with almost zero noise)
      for (var mi = 0; mi < trackedMemories.length; mi++) {
        var buf = trackedMemories[mi].buffer;
        if (!buf || buf.byteLength < 65536) continue;
        var u32 = new Uint32Array(buf);
        var limit = u32.length - 1;
        var f64Matches = [];
        for (var i = 0; i < limit; i++) {
          if (u32[i] === lo && u32[i + 1] === hi) {
            f64Matches.push(i);
            if (f64Matches.length >= MAX_CANDIDATES) break;
          }
        }
        if (f64Matches.length > 0) {
          nextGroups.push({ mode: "f64u", memIndex: mi, offsets: new Uint32Array(f64Matches) });
          total += f64Matches.length;
        }
      }

      // Pass 2 (fallback only if Float64 found 0 matches): Float32 & Int32
      if (total === 0) {
        for (var mi2 = 0; mi2 < trackedMemories.length; mi2++) {
          var buf2 = trackedMemories[mi2].buffer;
          if (!buf2 || buf2.byteLength < 65536) continue;
          var u32b = new Uint32Array(buf2);
          var f32Matches = [];
          for (var f = 0; f < u32b.length; f++) {
            if (u32b[f] === f32Word) {
              f32Matches.push(f);
              if (f32Matches.length >= MAX_CANDIDATES) break;
            }
          }
          if (f32Matches.length > 0) {
            nextGroups.push({ mode: "f32", memIndex: mi2, offsets: new Uint32Array(f32Matches) });
            total += f32Matches.length;
          }
          if (isInt && total < MAX_CANDIDATES) {
            var i32 = new Int32Array(buf2);
            var iMatches = [];
            for (var j = 0; j < i32.length; j++) {
              if (i32[j] === num) {
                iMatches.push(j);
                if (iMatches.length >= MAX_CANDIDATES) break;
              }
            }
            if (iMatches.length > 0) {
              nextGroups.push({ mode: "i32", memIndex: mi2, offsets: new Uint32Array(iMatches) });
              total += iMatches.length;
            }
          }
        }
      }
    } else {
      for (var gi = 0; gi < scanCandidates.length; gi++) {
        var grp = scanCandidates[gi];
        var memObj = trackedMemories[grp.memIndex];
        if (!memObj || !memObj.buffer) continue;
        var offs = grp.offsets;
        var kept = [];
        if (grp.mode === "f64u") {
          var u32v = new Uint32Array(memObj.buffer);
          var maxI = u32v.length - 1;
          for (var k = 0; k < offs.length; k++) {
            var idx = offs[k];
            if (idx < maxI && u32v[idx] === lo && u32v[idx + 1] === hi) {
              kept.push(idx);
            }
          }
        } else if (grp.mode === "f32") {
          var u32f = new Uint32Array(memObj.buffer);
          for (var kf = 0; kf < offs.length; kf++) {
            var idxf = offs[kf];
            if (idxf < u32f.length && u32f[idxf] === f32Word) kept.push(idxf);
          }
        } else {
          var i32v = new Int32Array(memObj.buffer);
          for (var ki = 0; ki < offs.length; ki++) {
            var idxi = offs[ki];
            if (idxi < i32v.length && i32v[idxi] === num) kept.push(idxi);
          }
        }
        if (kept.length > 0) {
          nextGroups.push({ mode: grp.mode, memIndex: grp.memIndex, offsets: new Uint32Array(kept) });
          total += kept.length;
        }
      }
    }

    scanCandidates = nextGroups.length > 0 ? nextGroups : null;
    if (total === 0) {
      statusNote = "0 matches for " + num + ". Earn/spend cash, wait for counter to stop animating, and scan again.";
    } else if (total > 12) {
      statusNote = total.toLocaleString() + " Lua matches — earn or spend cash, type NEW amount, tap Next Scan.";
    } else {
      statusNote = "Found " + total + " exact match" + (total === 1 ? "" : "es") + "! Tap Set ∞ Money now.";
    }
    renderPanel();
  }

  function writeTarget(target) {
    var memObj = trackedMemories[target.memIndex];
    if (!memObj || !memObj.buffer) return;
    if (target.mode === "f64u") {
      var u32 = new Uint32Array(memObj.buffer);
      if (target.index + 1 < u32.length) {
        var pair = encodeF64Pair(target.value);
        u32[target.index] = pair[0];
        u32[target.index + 1] = pair[1];
      }
    } else if (target.mode === "f32") {
      var u32f = new Uint32Array(memObj.buffer);
      if (target.index < u32f.length) {
        u32f[target.index] = encodeF32Word(target.value);
      }
    } else {
      var i32 = new Int32Array(memObj.buffer);
      if (target.index < i32.length) {
        i32[target.index] = Math.min(2000000000, Math.max(0, Math.floor(target.value)));
      }
    }
  }

  function applyValueToCandidates(newVal) {
    if (!scanCandidates || scanCandidates.length === 0) {
      statusNote = "Type your current money and tap Scan first.";
      renderPanel();
      return;
    }
    var count = getCandidateCount();
    if (count > 50) {
      statusNote = count.toLocaleString() + " matches is too many — earn/spend once, type new amount, tap Next Scan first.";
      renderPanel();
      return;
    }
    var num = Number(newVal);
    if (!Number.isFinite(num)) return;
    var targets = [];
    for (var gi = 0; gi < scanCandidates.length; gi++) {
      var grp = scanCandidates[gi];
      for (var k = 0; k < grp.offsets.length; k++) {
        var t = { memIndex: grp.memIndex, mode: grp.mode, index: grp.offsets[k], value: num };
        writeTarget(t);
        targets.push(t);
      }
    }
    lockedTargets = targets;
    if (targets.length > 0 && targets.length <= 12) {
      setLockEnabled(true, true);
    }
    statusNote = "Set " + targets.length + " addr to " + num.toLocaleString() + "! Collect or spend $1 in-game to refresh the display.";
    renderPanel();
  }

  function setLockEnabled(next, silent) {
    lockEnabled = Boolean(next);
    if (lockTimer !== null) {
      clearInterval(lockTimer);
      lockTimer = null;
    }
    if (lockEnabled && lockedTargets.length > 0) {
      lockTimer = setInterval(function () {
        for (var i = 0; i < lockedTargets.length; i++) {
          writeTarget(lockedTargets[i]);
        }
      }, 220);
      if (!silent) statusNote = "Locked ∞ money (" + lockedTargets.length + " addr)";
    } else if (lockEnabled) {
      lockEnabled = false;
      if (!silent) statusNote = "Set ∞ Money first before locking.";
    } else {
      if (!silent) statusNote = "Money lock paused.";
    }
    if (!silent) renderPanel();
  }

  function getCandidateCount() {
    if (!scanCandidates) return 0;
    var n = 0;
    for (var i = 0; i < scanCandidates.length; i++) n += scanCandidates[i].offsets.length;
    return n;
  }

  // 5. Sleek Vesper-styled floating Mod Menu UI (safe DOM creation, no innerHTML)
  var rootEl = null;
  var panelEl = null;
  var bodyEl = null;
  var statusEl = null;
  var scanInputVal = "";
  var customAmountVal = String(DEFAULT_INF);

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === "style" && typeof attrs[k] === "object") {
          Object.assign(node.style, attrs[k]);
        } else if (k.indexOf("on") === 0 && typeof attrs[k] === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
        } else {
          node.setAttribute(k, String(attrs[k]));
        }
      });
    }
    if (children) {
      (Array.isArray(children) ? children : [children]).forEach(function (c) {
        if (c == null || c === false) return;
        node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
      });
    }
    return node;
  }

  function stopGameKeys(e) {
    e.stopPropagation();
  }

  function renderPanel() {
    if (!bodyEl || !panelEl) return;
    panelEl.style.display = panelOpen ? "flex" : "none";
    if (!panelOpen) return;

    if (statusEl) statusEl.textContent = statusNote;
    bodyEl.textContent = "";

    if (saveBoostReady) {
      bodyEl.appendChild(
        el("button", {
          type: "button",
          style: {
            width: "100%",
            padding: "8px 10px",
            borderRadius: "10px",
            border: "none",
            background: "linear-gradient(135deg, #34d399, #059669)",
            color: "#041c13",
            fontSize: "11px",
            fontWeight: "800",
            cursor: "pointer",
            marginBottom: "8px"
          },
          onClick: function () { window.location.reload(); }
        }, "★ Save Boosted! Tap to Reload with ∞ Money")
      );
    }

    // Tabs row
    var tabRow = el("div", {
      style: { display: "flex", gap: "6px", marginBottom: "10px" }
    });
    [
      { id: "live", label: "Live Money" },
      { id: "save", label: "Save Editor" }
    ].forEach(function (t) {
      var active = activePanelTab === t.id;
      tabRow.appendChild(
        el("button", {
          type: "button",
          style: {
            flex: "1",
            padding: "6px 8px",
            borderRadius: "8px",
            border: active ? "1px solid rgba(196,181,253,0.45)" : "1px solid rgba(255,255,255,0.1)",
            background: active ? "rgba(196,181,253,0.2)" : "rgba(255,255,255,0.05)",
            color: active ? "#ffffff" : "#cbc7e3",
            fontSize: "11px",
            fontWeight: "600",
            cursor: "pointer"
          },
          onClick: function () {
            activePanelTab = t.id;
            if (t.id === "save") scanExistingIdbSaves();
            renderPanel();
          }
        }, t.label)
      );
    });
    bodyEl.appendChild(tabRow);

    if (activePanelTab === "live") {
      var cCount = getCandidateCount();
      var hasActiveScan = Boolean(scanCandidates && cCount > 0);
      bodyEl.appendChild(
        el("p", {
          style: { margin: "0 0 8px 0", fontSize: "11px", color: "#cbc7e3", lineHeight: "1.4" }
        }, hasActiveScan
          ? "Step 2: Earn or spend a little money, type the NEW amount below, and tap Next Scan."
          : "Step 1: Wait for the money counter to stop moving, type your exact money below, and tap Scan.")
      );

      var scanInput = el("input", {
        type: "number",
        inputmode: "decimal",
        placeholder: hasActiveScan ? "New money amount..." : "Current money (e.g. 215)",
        value: scanInputVal,
        style: {
          width: "100%",
          boxSizing: "border-box",
          padding: "8px 10px",
          borderRadius: "9px",
          border: "1px solid rgba(255,255,255,0.16)",
          background: "rgba(10,9,18,0.85)",
          color: "#fff",
          fontSize: "12px",
          outline: "none",
          marginBottom: "7px"
        },
        onInput: function (e) { scanInputVal = e.target.value; },
        onKeydown: function (e) {
          stopGameKeys(e);
          if (e.key === "Enter") {
            runMemoryScan(scanInputVal, hasActiveScan);
          }
        },
        onKeyup: stopGameKeys,
        onKeypress: stopGameKeys
      });
      bodyEl.appendChild(scanInput);

      var btnRow = el("div", { style: { display: "flex", gap: "6px", marginBottom: "10px" } }, [
        el("button", {
          type: "button",
          style: {
            flex: "1",
            padding: "8px 10px",
            borderRadius: "9px",
            border: "none",
            background: hasActiveScan ? "#60a5fa" : "#c4b5fd",
            color: "#0b0a14",
            fontSize: "11.5px",
            fontWeight: "700",
            cursor: "pointer"
          },
          onClick: function () { runMemoryScan(scanInputVal, hasActiveScan); }
        }, hasActiveScan ? "Next Scan (" + cCount.toLocaleString() + ")" : "Scan Money"),
        el("button", {
          type: "button",
          style: {
            padding: "8px 10px",
            borderRadius: "9px",
            border: "1px solid rgba(255,255,255,0.14)",
            background: "rgba(255,255,255,0.06)",
            color: "#cbc7e3",
            fontSize: "11px",
            cursor: "pointer"
          },
          onClick: function () {
            scanCandidates = null;
            scanInputVal = "";
            statusNote = "Scan reset. Type current money and tap Scan.";
            renderPanel();
          }
        }, "Reset")
      ]);
      bodyEl.appendChild(btnRow);

      var amtInput = el("input", {
        type: "number",
        inputmode: "decimal",
        placeholder: "Target money (e.g. 999999999)",
        value: customAmountVal,
        style: {
          width: "100%",
          boxSizing: "border-box",
          padding: "7px 10px",
          borderRadius: "9px",
          border: "1px solid rgba(255,255,255,0.14)",
          background: "rgba(10,9,18,0.85)",
          color: "#fff",
          fontSize: "12px",
          outline: "none",
          marginBottom: "7px"
        },
        onInput: function (e) { customAmountVal = e.target.value; },
        onKeydown: stopGameKeys,
        onKeyup: stopGameKeys,
        onKeypress: stopGameKeys
      });
      bodyEl.appendChild(amtInput);

      var readyToSet = hasActiveScan && cCount <= 50;
      var actionRow = el("div", { style: { display: "flex", gap: "6px", marginBottom: "8px" } }, [
        el("button", {
          type: "button",
          style: {
            flex: "1",
            padding: "8px 10px",
            borderRadius: "9px",
            border: "none",
            background: readyToSet
              ? "linear-gradient(135deg, #34d399, #10b981)"
              : "rgba(52,211,153,0.28)",
            color: readyToSet ? "#062117" : "#a7f3d0",
            fontSize: "11.5px",
            fontWeight: "800",
            cursor: "pointer"
          },
          onClick: function () { applyValueToCandidates(customAmountVal || DEFAULT_INF); }
        }, "Set ∞ Money"),
        el("button", {
          type: "button",
          style: {
            padding: "8px 10px",
            borderRadius: "9px",
            border: lockEnabled ? "1px solid rgba(52,211,153,0.6)" : "1px solid rgba(255,255,255,0.16)",
            background: lockEnabled ? "rgba(52,211,153,0.24)" : "rgba(255,255,255,0.06)",
            color: lockEnabled ? "#6ee7b7" : "#eceaf8",
            fontSize: "11px",
            fontWeight: "600",
            cursor: "pointer"
          },
          onClick: function () { setLockEnabled(!lockEnabled, false); }
        }, lockEnabled ? "Locked ✓" : "Lock ∞")
      ]);
      bodyEl.appendChild(actionRow);

      bodyEl.appendChild(
        el("p", {
          style: { margin: "4px 0 0 0", fontSize: "10px", color: "#9e9bb8", lineHeight: "1.35" }
        }, "Tip: The yellow +150 cash button on the left is also instant & free (zero ads).")
      );
    } else {
      // Save Editor tab
      var toggleBtn = el("button", {
        type: "button",
        style: {
          width: "100%",
          padding: "7px 10px",
          borderRadius: "9px",
          border: autoBoost ? "1px solid rgba(52,211,153,0.45)" : "1px solid rgba(255,255,255,0.14)",
          background: autoBoost ? "rgba(52,211,153,0.16)" : "rgba(255,255,255,0.05)",
          color: autoBoost ? "#a7f3d0" : "#cbc7e3",
          fontSize: "11px",
          fontWeight: "600",
          cursor: "pointer",
          marginBottom: "8px"
        },
        onClick: function () {
          autoBoost = !autoBoost;
          try { localStorage.setItem(AUTO_KEY, autoBoost ? "1" : "0"); } catch (_) {}
          statusNote = autoBoost ? "Auto-boost on save enabled." : "Auto-boost paused.";
          renderPanel();
        }
      }, autoBoost ? "Auto-Boost Currency on Save: ON" : "Auto-Boost Currency on Save: OFF");
      bodyEl.appendChild(toggleBtn);

      var saveKeys = Object.keys(discoveredSaves);
      if (saveKeys.length === 0) {
        bodyEl.appendChild(
          el("p", {
            style: { margin: "6px 0 8px 0", fontSize: "11px", color: "#9e9bb8", lineHeight: "1.4" }
          }, "No save file detected yet. Play for a few seconds, then tap Refresh Saves.")
        );
      } else {
        var listBox = el("div", {
          style: {
            maxHeight: "180px",
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: "5px",
            marginBottom: "8px"
          }
        });
        saveKeys.forEach(function (sk) {
          var info = discoveredSaves[sk];
          var sorted = info.entries.slice().sort(function (a, b) {
            return (b.isCurrency ? 1 : 0) - (a.isCurrency ? 1 : 0);
          });
          sorted.slice(0, 40).forEach(function (ent) {
            listBox.appendChild(
              el("div", {
                style: {
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "6px",
                  padding: "5px 7px",
                  borderRadius: "7px",
                  background: ent.isCurrency ? "rgba(52,211,153,0.12)" : "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  fontSize: "10.5px"
                }
              }, [
                el("span", {
                  style: {
                    color: ent.isCurrency ? "#6ee7b7" : "#dcd8f0",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    maxWidth: "120px"
                  },
                  title: ent.path
                }, ent.path),
                el("span", { style: { color: "#9e9bb8", fontVariantNumeric: "tabular-nums" } }, String(Math.round(ent.value))),
                el("button", {
                  type: "button",
                  style: {
                    padding: "2px 6px",
                    borderRadius: "5px",
                    border: "none",
                    background: "#c4b5fd",
                    color: "#100f1a",
                    fontSize: "10px",
                    fontWeight: "700",
                    cursor: "pointer"
                  },
                  onClick: function () {
                    if (info.format === "hdtb") {
                      var dv = new DataView(info.bytes.buffer, info.bytes.byteOffset, info.bytes.byteLength);
                      dv.setFloat64(ent.offset, DEFAULT_INF, true);
                      ent.value = DEFAULT_INF;
                    } else if (info.format === "json" && info.jsonObj) {
                      setJsonPath(info.jsonObj, ent.path, DEFAULT_INF);
                      ent.value = DEFAULT_INF;
                    }
                    writePatchedSaveToIdb(info, true);
                  }
                }, "999M")
              ])
            );
          });
        });
        bodyEl.appendChild(listBox);
      }

      var saveBtnRow = el("div", { style: { display: "flex", gap: "6px" } }, [
        el("button", {
          type: "button",
          style: {
            flex: "1",
            padding: "6px 8px",
            borderRadius: "8px",
            border: "1px solid rgba(255,255,255,0.14)",
            background: "rgba(255,255,255,0.07)",
            color: "#fff",
            fontSize: "11px",
            fontWeight: "600",
            cursor: "pointer"
          },
          onClick: function () {
            try {
              if (window.FS && typeof window.FS.syncfs === "function") {
                window.FS.syncfs(false, function () { scanExistingIdbSaves(); });
                return;
              }
            } catch (_) {}
            scanExistingIdbSaves();
          }
        }, "Refresh Saves"),
        el("button", {
          type: "button",
          style: {
            padding: "6px 8px",
            borderRadius: "8px",
            border: "1px solid rgba(251,113,133,0.35)",
            background: "rgba(251,113,133,0.12)",
            color: "#fda4af",
            fontSize: "11px",
            cursor: "pointer"
          },
          onClick: function () {
            if (!origIdbDelete) return;
            var names = Object.keys(activeModDbNames);
            if (names.indexOf("/data" + MOD_DB_SUFFIX) === -1) names.push("/data" + MOD_DB_SUFFIX);
            names.forEach(function (n) { origIdbDelete(n); });
            discoveredSaves = Object.create(null);
            statusNote = "Mod save wiped. Reloading...";
            renderPanel();
            setTimeout(function () { window.location.reload(); }, 250);
          }
        }, "Wipe Mod Save")
      ]);
      bodyEl.appendChild(saveBtnRow);
    }
  }

  function mountUi() {
    if (rootEl || !document.body) return;
    rootEl = el("div", {
      id: "vesper-mm-mod-root",
      style: {
        position: "fixed",
        top: "12px",
        right: "12px",
        zIndex: "2147483640",
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
        gap: "8px",
        fontFamily: '"Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, sans-serif',
        pointerEvents: "none"
      }
    });

    var pill = el("button", {
      type: "button",
      style: {
        pointerEvents: "auto",
        display: "inline-flex",
        alignItems: "center",
        gap: "6px",
        padding: "7px 12px",
        borderRadius: "999px",
        border: "1px solid rgba(196,181,253,0.4)",
        background: "rgba(18,17,29,0.88)",
        backdropFilter: "blur(14px)",
        WebkitBackdropFilter: "blur(14px)",
        color: "#ffffff",
        fontSize: "12px",
        fontWeight: "700",
        letterSpacing: "0.01em",
        boxShadow: "0 10px 28px rgba(0,0,0,0.45)",
        cursor: "pointer"
      },
      onClick: function () {
        panelOpen = !panelOpen;
        if (panelOpen) {
          discoverEmscriptenMemory();
          if (activePanelTab === "save") scanExistingIdbSaves();
        }
        renderPanel();
      }
    }, [
      el("span", { style: { color: "#34d399", fontSize: "14px", lineHeight: "1" } }, "∞"),
      "Money Mod"
    ]);

    statusEl = el("div", {
      style: {
        fontSize: "10.5px",
        color: "#a7f3d0",
        background: "rgba(52,211,153,0.1)",
        border: "1px solid rgba(52,211,153,0.22)",
        borderRadius: "8px",
        padding: "5px 8px",
        marginTop: "8px",
        wordBreak: "break-word"
      }
    }, statusNote);

    bodyEl = el("div");

    panelEl = el("div", {
      style: {
        pointerEvents: "auto",
        display: "none",
        flexDirection: "column",
        width: "268px",
        maxWidth: "calc(100vw - 24px)",
        padding: "12px",
        borderRadius: "16px",
        border: "1px solid rgba(255,255,255,0.14)",
        background: "rgba(18,17,29,0.93)",
        backdropFilter: "blur(18px)",
        WebkitBackdropFilter: "blur(18px)",
        color: "#eceaf8",
        boxShadow: "0 20px 50px rgba(0,0,0,0.6)"
      },
      onMousedown: function (e) { e.stopPropagation(); },
      onTouchstart: function (e) { e.stopPropagation(); }
    }, [
      el("div", {
        style: {
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "8px"
        }
      }, [
        el("span", { style: { fontSize: "12px", fontWeight: "700", color: "#fff" } }, "Monkey Mart ∞ Mod"),
        el("button", {
          type: "button",
          style: {
            border: "none",
            background: "transparent",
            color: "#9e9bb8",
            fontSize: "14px",
            cursor: "pointer",
            padding: "0 4px"
          },
          onClick: function () {
            panelOpen = false;
            renderPanel();
          }
        }, "×")
      ]),
      bodyEl,
      statusEl
    ]);

    rootEl.appendChild(pill);
    rootEl.appendChild(panelEl);
    document.body.appendChild(rootEl);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountUi, { once: true });
  } else {
    mountUi();
  }
  window.addEventListener("load", function () {
    mountUi();
    setTimeout(scanExistingIdbSaves, 2500);
  });
})();
`;
