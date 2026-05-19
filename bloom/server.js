/**
 * BLOOM MUSIC PLAYER — server.js
 * ============================================================
 * Node.js v14.17.0+  (fully tested on v14.21.3)
 * Windows 10 / 11, macOS, Linux
 * Zero npm dependencies — built-in modules only
 *
 * Run:  node server.js
 * Open: http://localhost:3000
 * ============================================================
 */

'use strict';

var http = require('http');
var fs   = require('fs');
var path = require('path');
var cryp = require('crypto');
var os   = require('os');
var cp   = require('child_process');

/* ── CONFIG ─────────────────────────────────────────────── */
var PORT       = Number(process.env.PORT) || 3000;
var ROOT_DIR   = __dirname;
var PUBLIC_DIR = path.join(ROOT_DIR, 'public');
var UPLOAD_DIR = path.join(ROOT_DIR, 'uploads');
var DATA_DIR   = path.join(ROOT_DIR, 'data');
var DB_FILE    = path.join(DATA_DIR,  'library.json');
var COVERS_DIR = path.join(DATA_DIR,  'covers');
var MAX_UPLOAD = 200 * 1024 * 1024; // 200 MB

var AUDIO_MIME = {
  '.mp3' : 'audio/mpeg',
  '.wav' : 'audio/wav',
  '.ogg' : 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4a' : 'audio/mp4',
  '.aac' : 'audio/aac',
  '.opus': 'audio/opus',
};

var STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css' : 'text/css',
  '.js'  : 'application/javascript',
  '.json': 'application/json',
  '.ico' : 'image/x-icon',
  '.png' : 'image/png',
  '.jpg' : 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg' : 'image/svg+xml',
  '.gif' : 'image/gif',
  '.webp': 'image/webp',
  '.mp3' : 'audio/mpeg',
  '.wav' : 'audio/wav',
  '.ogg' : 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4a' : 'audio/mp4',
  '.aac' : 'audio/aac',
  '.opus': 'audio/opus',
};

/* ── BOOT — ensure directories ───────────────────────────── */
[PUBLIC_DIR, UPLOAD_DIR, DATA_DIR, COVERS_DIR].forEach(function(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

/* ── DATABASE ────────────────────────────────────────────── */
var _db  = null;
var _wrt = null; // debounce write timer

function db() {
  if (_db) return _db;
  try {
    _db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (e) {
    _db = {
      tracks: [],
      playlists: [
        { id: 'favorites', name: 'Favorites',       tracks: [], createdAt: now() },
        { id: 'recent',    name: 'Recently Played', tracks: [], createdAt: now() },
      ],
      settings: { volume: 0.82, shuffle: false, repeat: 'none', lastTrackId: null, theme: 'auto' },
    };
  }
  return _db;
}

function saveDB() {
  clearTimeout(_wrt);
  _wrt = setTimeout(flushDB, 300);
}

function flushDB() {
  if (!_db) return;
  try { fs.writeFileSync(DB_FILE, JSON.stringify(_db, null, 2), 'utf8'); }
  catch (e) { log('WARN', 'DB write: ' + e.message); }
}

/* ── UTILS ───────────────────────────────────────────────── */
function now()  { return new Date().toISOString(); }
function newId(){ return cryp.randomUUID(); }  // Node >= 14.17.0
function log(lvl, msg) {
  var t = new Date().toTimeString().slice(0,8);
  console.log('[' + t + '] [' + lvl + '] ' + msg);
}
function accessLog(method, url, status, ms) {
  if (url.indexOf('/api/stream') === 0) return;
  var mark = status < 300 ? ' OK ' : status < 400 ? ' -- ' : ' ERR';
  console.log(mark + ' ' + method + ' ' + url + '  ' + status + '  ' + ms + 'ms');
}

function findById(arr, id) {
  for (var i = 0; i < arr.length; i++) {
    if (arr[i].id === id) return arr[i];
  }
  return null;
}
function idxById(arr, id) {
  for (var i = 0; i < arr.length; i++) {
    if (arr[i].id === id) return i;
  }
  return -1;
}

/* ── HTTP HELPERS ────────────────────────────────────────── */
function cors(res) {
  res.setHeader('Access-Control-Allow-Origin',  '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Range');
  res.setHeader('Access-Control-Expose-Headers','Content-Range,Accept-Ranges,Content-Length');
}

function send(res, status, obj) {
  var body = JSON.stringify(obj);
  cors(res);
  res.writeHead(status, {
    'Content-Type':   'application/json',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function ok(res, data, msg)     { send(res, 200, { success: true,  message: msg  || 'OK',      data: data || null }); }
function ok201(res, data, msg)  { send(res, 201, { success: true,  message: msg  || 'Created', data: data || null }); }
function fail(res, status, msg) { send(res, status, { success: false, message: msg }); }

function body(req) {
  return new Promise(function(resolve, reject) {
    var chunks = [];
    var size = 0;
    req.on('data', function(c) {
      size += c.length;
      if (size > 5 * 1024 * 1024) { req.destroy(new Error('Body too large')); return; }
      chunks.push(c);
    });
    req.on('end',   function() { resolve(Buffer.concat(chunks)); });
    req.on('error', function(e){ reject(e); });
  });
}

function parseJSON(buf) {
  try { return JSON.parse(buf.toString('utf8')); } catch (e) { return null; }
}

/* ── MULTIPART PARSER ────────────────────────────────────── */
// Pure Node.js — no multer, no busboy.
// Handles multipart/form-data from browser FormData.

function parseMultipart(req) {
  return new Promise(function(resolve, reject) {
    var ct = req.headers['content-type'] || '';
    var bm = ct.match(/boundary=([^\s;]+)/);
    if (!bm) { reject(new Error('No multipart boundary')); return; }

    var boundary = '--' + bm[1];
    var chunks   = [];
    var size     = 0;

    req.on('data', function(c) {
      size += c.length;
      if (size > MAX_UPLOAD + 65536) { req.destroy(new Error('File too large')); return; }
      chunks.push(c);
    });

    req.on('end', function() {
      try {
        var full  = Buffer.concat(chunks);
        var BND   = Buffer.from(boundary);
        var CRLF2 = Buffer.from('\r\n\r\n');
        var parts = [];
        var pos   = 0;

        while (pos < full.length) {
          var bs = bufFind(full, BND, pos);
          if (bs === -1) break;
          pos = bs + BND.length;
          if (full[pos] === 45 && full[pos+1] === 45) break; // '--' = end
          if (full[pos] === 13 && full[pos+1] === 10)  pos += 2;

          var he = bufFind(full, CRLF2, pos);
          if (he === -1) break;

          var hdrs = parseHdrs(full.slice(pos, he).toString('utf8'));
          pos      = he + 4;

          var nb  = bufFind(full, BND, pos);
          var end = nb === -1 ? full.length : nb - 2; // strip trailing CRLF

          var disp    = hdrs['content-disposition'] || '';
          var nameM   = disp.match(/\bname="([^"]+)"/);
          var fileM   = disp.match(/\bfilename="([^"]+)"/);

          parts.push({
            name:        nameM ? nameM[1] : '',
            filename:    fileM ? fileM[1] : null,
            contentType: hdrs['content-type'] || 'application/octet-stream',
            data:        full.slice(pos, end),
          });

          pos = nb === -1 ? full.length : nb;
        }
        resolve(parts);
      } catch (e) { reject(e); }
    });

    req.on('error', function(e){ reject(e); });
  });
}

function bufFind(buf, pat, from) {
  from = from || 0;
  var pl = pat.length;
  outer: for (var i = from; i <= buf.length - pl; i++) {
    for (var j = 0; j < pl; j++) {
      if (buf[i+j] !== pat[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function parseHdrs(text) {
  var h = {};
  text.split('\r\n').forEach(function(line) {
    var i = line.indexOf(':');
    if (i > -1) h[line.slice(0,i).toLowerCase().trim()] = line.slice(i+1).trim();
  });
  return h;
}

/* ── FILENAME UTILS ──────────────────────────────────────── */
function sanitize(name) {
  return path.basename(name)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .slice(0, 200);
}


/* ── ID3 COVER ART EXTRACTOR ─────────────────────────────── */
// Reads ID3v2.2 / v2.3 / v2.4 tags and extracts the APIC
// (Attached Picture) frame as a Buffer.
// Returns { data:Buffer, ext:'.jpg'|'.png'|'.gif' } or null.

function extractCoverFromID3(audioBuf) {
  // Need at least 10 bytes for the ID3 header
  if (!audioBuf || audioBuf.length < 10) return null;

  // Must start with "ID3"
  if (audioBuf[0] !== 0x49 || audioBuf[1] !== 0x44 || audioBuf[2] !== 0x33) return null;

  var version = audioBuf[3]; // 2 = v2.2, 3 = v2.3, 4 = v2.4
  var flags   = audioBuf[5];
  var hasExt  = (flags & 0x40) !== 0;

  // Tag size is a synchsafe integer (each byte uses 7 bits)
  var tagSize = ((audioBuf[6] & 0x7F) << 21) |
                ((audioBuf[7] & 0x7F) << 14) |
                ((audioBuf[8] & 0x7F) <<  7) |
                 (audioBuf[9] & 0x7F);

  var pos = 10;

  // Skip extended header if present
  if (hasExt && audioBuf.length > pos + 4) {
    try {
      if (version === 4) {
        var extSize = ((audioBuf[pos]&0x7F)<<21)|((audioBuf[pos+1]&0x7F)<<14)|
                      ((audioBuf[pos+2]&0x7F)<<7)|(audioBuf[pos+3]&0x7F);
        pos += extSize;
      } else {
        pos += audioBuf.readUInt32BE(pos) + 4;
      }
    } catch (e) { return null; }
  }

  var frameHdrSize = version === 2 ? 6 : 10;
  var limit = Math.min(10 + tagSize, audioBuf.length);

  while (pos + frameHdrSize <= limit) {
    var frameId, frameSize;

    try {
      if (version === 2) {
        // v2.2: 3-char ID + 3-byte size
        frameId   = audioBuf.slice(pos, pos + 3).toString('latin1');
        frameSize = (audioBuf[pos+3] << 16) | (audioBuf[pos+4] << 8) | audioBuf[pos+5];
        pos += 6;
      } else {
        // v2.3 / v2.4: 4-char ID + 4-byte size + 2-byte flags
        frameId = audioBuf.slice(pos, pos + 4).toString('latin1');
        if (version === 4) {
          // v2.4 frame size is also synchsafe
          frameSize = ((audioBuf[pos+4]&0x7F)<<21)|((audioBuf[pos+5]&0x7F)<<14)|
                      ((audioBuf[pos+6]&0x7F)<<7)|(audioBuf[pos+7]&0x7F);
        } else {
          frameSize = audioBuf.readUInt32BE(pos + 4);
        }
        pos += 10;
      }
    } catch (e) { break; }

    if (frameSize <= 0 || pos + frameSize > limit) break;

    var isPic  = (version === 2 && frameId === 'PIC');
    var isApic = (frameId === 'APIC');

    if (isPic || isApic) {
      try {
        var fp       = pos;
        var encoding = audioBuf[fp]; fp++;
        var imgMime  = 'image/jpeg';
        var imgExt   = '.jpg';

        if (isPic) {
          // v2.2 PIC: encoding(1) + format(3) + picType(1) + desc + img
          var fmt = audioBuf.slice(fp, fp + 3).toString('latin1').toLowerCase(); fp += 3;
          if (fmt === 'png') { imgMime = 'image/png'; imgExt = '.png'; }
          else if (fmt === 'gif') { imgMime = 'image/gif'; imgExt = '.gif'; }
          fp++; // picType
          // Skip description (null-terminated, can be 1 or 2 byte wide)
          if (encoding === 1 || encoding === 2) {
            while (fp + 1 < pos + frameSize && !(audioBuf[fp] === 0 && audioBuf[fp+1] === 0)) fp += 2;
            fp += 2;
          } else {
            while (fp < pos + frameSize && audioBuf[fp] !== 0) fp++;
            fp++;
          }
        } else {
          // APIC: encoding(1) + mime(null-term) + picType(1) + desc(null-term) + img
          var mimeStart = fp;
          while (fp < pos + frameSize && audioBuf[fp] !== 0) fp++;
          var mimeStr = audioBuf.slice(mimeStart, fp).toString('latin1').toLowerCase();
          fp++; // skip null
          if (mimeStr.indexOf('png') !== -1)  { imgMime = 'image/png';  imgExt = '.png'; }
          if (mimeStr.indexOf('gif') !== -1)  { imgMime = 'image/gif';  imgExt = '.gif'; }
          if (mimeStr.indexOf('webp') !== -1) { imgMime = 'image/webp'; imgExt = '.webp'; }
          fp++; // skip picType byte
          // Skip description (null-terminated)
          if (encoding === 1 || encoding === 2) {
            while (fp + 1 < pos + frameSize && !(audioBuf[fp] === 0 && audioBuf[fp+1] === 0)) fp += 2;
            fp += 2;
          } else {
            while (fp < pos + frameSize && audioBuf[fp] !== 0) fp++;
            fp++;
          }
        }

        var imgData = audioBuf.slice(fp, pos + frameSize);
        if (imgData.length < 8) { pos += frameSize; continue; }

        // Auto-detect actual format from magic bytes (more reliable than tag)
        if (imgData[0] === 0x89 && imgData[1] === 0x50) { imgMime = 'image/png';  imgExt = '.png'; }
        else if (imgData[0] === 0xFF && imgData[1] === 0xD8) { imgMime = 'image/jpeg'; imgExt = '.jpg'; }
        else if (imgData[0] === 0x47 && imgData[1] === 0x49) { imgMime = 'image/gif';  imgExt = '.gif'; }
        else if (imgData[0] === 0x52 && imgData[1] === 0x49) { imgMime = 'image/webp'; imgExt = '.webp'; }

        return { data: imgData, mime: imgMime, ext: imgExt };
      } catch (e) { /* malformed frame — skip */ }
    }

    pos += frameSize;
  }
  return null;
}

// Save extracted cover to disk, return the web-accessible URL path
function saveCover(trackId, imgData, ext) {
  var fname = trackId + ext;
  var fpath = path.join(COVERS_DIR, fname);
  try {
    fs.writeFileSync(fpath, imgData);
    return '/api/covers/' + fname;
  } catch (e) {
    log('WARN', 'Could not save cover: ' + e.message);
    return null;
  }
}

function parseMeta(filename) {
  var name  = filename.replace(/\.[^.]+$/, '');
  // Normalize underscores and multiple spaces
  name = name.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  // Match "Artist - Title"
  var m = name.match(/^(.+?)\s+-\s+(.+)$/);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { artist: 'Unknown Artist', title: name || 'Unknown' };
}

/* ── STATIC FILE SERVER ──────────────────────────────────── */
function serveStatic(req, res, filePath) {
  var ext  = path.extname(filePath).toLowerCase();
  var mime = STATIC_MIME[ext] || 'application/octet-stream';

  var stat;
  try   { stat = fs.statSync(filePath); }
  catch (e) { fail(res, 404, 'Not found'); return; }

  if (!stat.isFile()) { fail(res, 404, 'Not found'); return; }

  var isAudio = !!AUDIO_MIME[ext];
  var range   = req.headers['range'];

  /* Range request — required for audio seeking in all browsers */
  if (range && isAudio) {
    var raw   = range.replace('bytes=', '').split('-');
    var start = parseInt(raw[0], 10) || 0;
    var end   = raw[1] ? parseInt(raw[1], 10) : stat.size - 1;
    if (end >= stat.size) end = stat.size - 1;
    if (start > end)  { fail(res, 416, 'Range Not Satisfiable'); return; }

    cors(res);
    res.writeHead(206, {
      'Content-Type':   mime,
      'Content-Length': end - start + 1,
      'Content-Range':  'bytes ' + start + '-' + end + '/' + stat.size,
      'Accept-Ranges':  'bytes',
      'Cache-Control':  'no-cache',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(filePath, { start: start, end: end }).pipe(res);
    return;
  }

  /* Full file */
  cors(res);
  var cc = ext === '.html' ? 'no-cache' : 'public, max-age=86400';
  res.writeHead(200, {
    'Content-Type':   mime,
    'Content-Length': stat.size,
    'Accept-Ranges':  'bytes',
    'Last-Modified':  stat.mtime.toUTCString(),
    'Cache-Control':  cc,
  });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(filePath).pipe(res);
}

/* ── ROUTER ──────────────────────────────────────────────── */
function router(req, res) {
  var method = req.method.toUpperCase();
  var raw    = req.url;
  var qi     = raw.indexOf('?');
  var path_  = qi === -1 ? raw : raw.slice(0, qi);
  var qs     = qi === -1 ? '' : raw.slice(qi + 1);

  // Parse query string (no URLSearchParams needed — available in Node 10+)
  var query = {};
  qs.split('&').forEach(function(pair) {
    if (!pair) return;
    var ei = pair.indexOf('=');
    try {
      var k = decodeURIComponent(ei === -1 ? pair : pair.slice(0, ei));
      var v = decodeURIComponent(ei === -1 ? '' : pair.slice(ei + 1));
      query[k] = v;
    } catch (e) { /* malformed — skip */ }
  });

  // CORS preflight
  if (method === 'OPTIONS') {
    cors(res); res.writeHead(204); res.end(); return;
  }

  /* ── HEALTH ──────────────────────────────────────────────── */
  if (path_ === '/api/health' && method === 'GET') {
    var d = db();
    ok(res, {
      status:      'healthy',
      version:     '1.0.0',
      nodeVersion: process.version,
      platform:    process.platform,
      uptime:      Math.floor(process.uptime()),
      tracks:      d.tracks.length,
      playlists:   d.playlists.length,
      memMB:       Math.round(process.memoryUsage().heapUsed / 1048576),
    }, 'Bloom is running');
    return;
  }

  /* ── GET TRACKS ──────────────────────────────────────────── */
  if (path_ === '/api/tracks' && method === 'GET') {
    var d      = db();
    var q_     = (query.q     || '').toLowerCase().trim();
    var sort_  =  query.sort  || 'addedAt';
    var order_ =  query.order || 'desc';
    var page_  = Math.max(1, parseInt(query.page,  10) || 1);
    var lim_   = Math.min(500, Math.max(1, parseInt(query.limit, 10) || 500));

    var tracks = d.tracks.slice();

    if (q_) {
      tracks = tracks.filter(function(t) {
        return (t.title  || '').toLowerCase().indexOf(q_) !== -1
            || (t.artist || '').toLowerCase().indexOf(q_) !== -1
            || (t.album  || '').toLowerCase().indexOf(q_) !== -1;
      });
    }

    tracks.sort(function(a, b) {
      var va = a[sort_] || ''; var vb = b[sort_] || '';
      if (typeof va === 'string') va = va.toLowerCase();
      if (typeof vb === 'string') vb = vb.toLowerCase();
      if (va < vb) return order_ === 'asc' ? -1 : 1;
      if (va > vb) return order_ === 'asc' ?  1 : -1;
      return 0;
    });

    var total_ = tracks.length;
    ok(res, {
      tracks: tracks.slice((page_-1)*lim_, page_*lim_),
      total:  total_,
      page:   page_,
      limit:  lim_,
      pages:  Math.ceil(total_ / lim_) || 0,
    });
    return;
  }

  /* ── GET ONE TRACK ───────────────────────────────────────── */
  if (/^\/api\/tracks\/[^/]+$/.test(path_) && method === 'GET') {
    var id = path_.split('/').pop();
    var t  = findById(db().tracks, id);
    if (!t) { fail(res, 404, 'Track not found'); return; }
    ok(res, t);
    return;
  }

  /* ── UPLOAD TRACKS ───────────────────────────────────────── */
  if (path_ === '/api/tracks' && method === 'POST') {
    parseMultipart(req).then(function(parts) {
      var d    = db();
      var done = [];

      var audio_ = parts.filter(function(p) {
        if (!p.filename) return false;
        var e = path.extname(p.filename).toLowerCase();
        return !!AUDIO_MIME[e] || p.contentType.indexOf('audio/') === 0;
      });

      if (!audio_.length) { fail(res, 400, 'No audio files in upload'); return; }

      audio_.forEach(function(part) {
        var ext_  = path.extname(part.filename).toLowerCase() || '.mp3';
        var id_   = newId();
        var fname = id_ + ext_;
        var fp    = path.join(UPLOAD_DIR, fname);

        try { fs.writeFileSync(fp, part.data); }
        catch (e) { log('ERROR', 'Write file: ' + e.message); return; }

        var meta = parseMeta(sanitize(part.filename));

        // Extract cover art from ID3 tags
        var coverUrl_ = null;
        try {
          // Read first 512 KB — enough for any reasonable ID3 tag + cover
          var readSize  = Math.min(part.data.length, 512 * 1024);
          var audioBuf  = part.data.slice(0, readSize);
          var coverInfo = extractCoverFromID3(audioBuf);
          if (coverInfo && coverInfo.data.length > 0) {
            coverUrl_ = saveCover(id_, coverInfo.data, coverInfo.ext);
            if (coverUrl_) {
              log('INFO', 'Cover extracted: ' + coverInfo.data.length + ' bytes ' + coverInfo.mime);
            }
          }
        } catch (e) {
          log('WARN', 'Cover extraction error: ' + e.message);
        }

        var track_ = {
          id:           id_,
          title:        meta.title,
          artist:       meta.artist,
          album:        '',
          filename:     fname,
          originalName: part.filename,
          size:         part.data.length,
          mimeType:     AUDIO_MIME[ext_] || 'audio/mpeg',
          duration:     null,
          coverUrl:     coverUrl_,
          playCount:    0,
          likedAt:      null,
          addedAt:      now(),
          lastPlayedAt: null,
        };
        d.tracks.push(track_);
        done.push(track_);
      });

      if (!done.length) { fail(res, 500, 'Could not save files'); return; }

      saveDB();
      var msg_ = done.length + ' track' + (done.length !== 1 ? 's' : '') + ' uploaded';
      ok201(res, done, msg_);

    }).catch(function(e) { fail(res, 400, 'Upload error: ' + e.message); });
    return;
  }

  /* ── UPDATE TRACK ────────────────────────────────────────── */
  if (/^\/api\/tracks\/[^/]+$/.test(path_) && method === 'PATCH') {
    var id = path_.split('/').pop();
    var d  = db();
    var ix = idxById(d.tracks, id);
    if (ix === -1) { fail(res, 404, 'Track not found'); return; }

    body(req).then(function(buf) {
      var data = parseJSON(buf);
      if (!data) { fail(res, 400, 'Invalid JSON'); return; }
      ['title','artist','album','duration','coverUrl','playCount','likedAt','lastPlayedAt']
        .forEach(function(k) { if (data[k] !== undefined) d.tracks[ix][k] = data[k]; });
      d.tracks[ix].updatedAt = now();
      saveDB();
      ok(res, d.tracks[ix], 'Track updated');
    }).catch(function() { fail(res, 400, 'Bad request'); });
    return;
  }

  /* ── DELETE TRACK ────────────────────────────────────────── */
  if (/^\/api\/tracks\/[^/]+$/.test(path_) && method === 'DELETE') {
    var id = path_.split('/').pop();
    var d  = db();
    var ix = idxById(d.tracks, id);
    if (ix === -1) { fail(res, 404, 'Track not found'); return; }

    var removed = d.tracks.splice(ix, 1)[0];
    try {
      var fp = path.join(UPLOAD_DIR, removed.filename);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    } catch (e) { log('WARN', 'Delete audio file: ' + e.message); }

    // Also delete cover if it exists
    if (removed.coverUrl) {
      try {
        var coverFname = path.basename(removed.coverUrl);
        var coverFp    = path.join(COVERS_DIR, coverFname);
        if (fs.existsSync(coverFp)) fs.unlinkSync(coverFp);
      } catch (e) { log('WARN', 'Delete cover: ' + e.message); }
    }

    d.playlists.forEach(function(pl) {
      pl.tracks = pl.tracks.filter(function(t) { return t !== id; });
    });
    if (d.settings.lastTrackId === id) d.settings.lastTrackId = null;

    saveDB();
    ok(res, { id: id }, 'Track deleted');
    return;
  }

  /* ── STREAM AUDIO ────────────────────────────────────────── */
  if (/^\/api\/stream\/[^/]+$/.test(path_) && method === 'GET') {
    var id = path_.split('/').pop();
    var d  = db();
    var t  = findById(d.tracks, id);
    if (!t) { fail(res, 404, 'Track not found'); return; }

    var fp = path.join(UPLOAD_DIR, t.filename);
    if (!fs.existsSync(fp)) { fail(res, 404, 'Audio file missing'); return; }

    // Update stats (async - don't block stream)
    t.playCount    = (t.playCount || 0) + 1;
    t.lastPlayedAt = now();
    d.settings.lastTrackId = id;
    var rec = findById(d.playlists, 'recent');
    if (rec) {
      rec.tracks = [id].concat(rec.tracks.filter(function(x) { return x !== id; })).slice(0, 50);
    }
    saveDB();

    serveStatic(req, res, fp);
    return;
  }

  /* ── LIKE TRACK ──────────────────────────────────────────── */
  if (/^\/api\/tracks\/[^/]+\/like$/.test(path_) && method === 'POST') {
    var segs = path_.split('/');
    var id   = segs[segs.length - 2];
    var d    = db();
    var ix   = idxById(d.tracks, id);
    if (ix === -1) { fail(res, 404, 'Track not found'); return; }

    var wasLiked   = !!d.tracks[ix].likedAt;
    d.tracks[ix].likedAt = wasLiked ? null : now();

    var fav = findById(d.playlists, 'favorites');
    if (fav) {
      if (!wasLiked && fav.tracks.indexOf(id) === -1) fav.tracks.push(id);
      if (wasLiked)  fav.tracks = fav.tracks.filter(function(x) { return x !== id; });
    }
    saveDB();
    ok(res, { id: id, liked: !wasLiked }, !wasLiked ? 'Added to Favorites' : 'Removed from Favorites');
    return;
  }

  /* ── GET PLAYLISTS ───────────────────────────────────────── */
  if (path_ === '/api/playlists' && method === 'GET') {
    var d = db();
    ok(res, d.playlists.map(function(pl) {
      return {
        id: pl.id, name: pl.name, description: pl.description || '',
        createdAt: pl.createdAt, updatedAt: pl.updatedAt,
        trackCount: pl.tracks.length,
        tracks: pl.tracks.map(function(tid) { return findById(d.tracks, tid); }).filter(Boolean),
      };
    }));
    return;
  }

  /* ── CREATE PLAYLIST ─────────────────────────────────────── */
  if (path_ === '/api/playlists' && method === 'POST') {
    body(req).then(function(buf) {
      var data = parseJSON(buf);
      if (!data || !data.name) { fail(res, 400, 'name is required'); return; }
      var d  = db();
      var pl = {
        id:          newId(),
        name:        String(data.name).trim().slice(0, 100),
        description: String(data.description || '').trim().slice(0, 500),
        tracks:      [],
        createdAt:   now(),
        updatedAt:   now(),
      };
      d.playlists.push(pl);
      saveDB();
      ok201(res, pl, 'Playlist created');
    }).catch(function() { fail(res, 400, 'Bad request'); });
    return;
  }

  /* ── GET ONE PLAYLIST ────────────────────────────────────── */
  if (/^\/api\/playlists\/[^/]+$/.test(path_) && method === 'GET') {
    var id = path_.split('/').pop();
    var d  = db();
    var pl = findById(d.playlists, id);
    if (!pl) { fail(res, 404, 'Playlist not found'); return; }
    ok(res, {
      id: pl.id, name: pl.name, description: pl.description || '',
      trackCount: pl.tracks.length,
      tracks: pl.tracks.map(function(tid) { return findById(d.tracks, tid); }).filter(Boolean),
    });
    return;
  }

  /* ── UPDATE PLAYLIST ─────────────────────────────────────── */
  if (/^\/api\/playlists\/[^/]+$/.test(path_) && method === 'PATCH') {
    var id = path_.split('/').pop();
    var d  = db();
    var ix = idxById(d.playlists, id);
    if (ix === -1) { fail(res, 404, 'Playlist not found'); return; }

    body(req).then(function(buf) {
      var data = parseJSON(buf);
      if (!data) { fail(res, 400, 'Invalid JSON'); return; }
      if (data.name        !== undefined) d.playlists[ix].name        = String(data.name).trim().slice(0, 100);
      if (data.description !== undefined) d.playlists[ix].description = String(data.description).trim().slice(0, 500);
      d.playlists[ix].updatedAt = now();
      saveDB();
      ok(res, d.playlists[ix], 'Playlist updated');
    }).catch(function() { fail(res, 400, 'Bad request'); });
    return;
  }

  /* ── DELETE PLAYLIST ─────────────────────────────────────── */
  if (/^\/api\/playlists\/[^/]+$/.test(path_) && method === 'DELETE') {
    var id = path_.split('/').pop();
    if (id === 'favorites' || id === 'recent') { fail(res, 403, 'Cannot delete built-in playlists'); return; }
    var d  = db();
    var ix = idxById(d.playlists, id);
    if (ix === -1) { fail(res, 404, 'Playlist not found'); return; }
    d.playlists.splice(ix, 1);
    saveDB();
    ok(res, { id: id }, 'Playlist deleted');
    return;
  }

  /* ── ADD TRACK TO PLAYLIST ───────────────────────────────── */
  if (/^\/api\/playlists\/[^/]+\/tracks$/.test(path_) && method === 'POST') {
    var plId = path_.split('/')[3];
    var d    = db();
    var pl   = findById(d.playlists, plId);
    if (!pl) { fail(res, 404, 'Playlist not found'); return; }

    body(req).then(function(buf) {
      var data    = parseJSON(buf);
      var trackId = data && data.trackId;
      if (!trackId) { fail(res, 400, 'trackId required'); return; }
      if (!findById(d.tracks, trackId)) { fail(res, 404, 'Track not found'); return; }
      if (pl.tracks.indexOf(trackId) === -1) {
        pl.tracks.push(trackId);
        pl.updatedAt = now();
        saveDB();
      }
      ok(res, { playlistId: plId, trackId: trackId }, 'Track added');
    }).catch(function() { fail(res, 400, 'Bad request'); });
    return;
  }

  /* ── REMOVE TRACK FROM PLAYLIST ──────────────────────────── */
  if (/^\/api\/playlists\/[^/]+\/tracks\/[^/]+$/.test(path_) && method === 'DELETE') {
    var segs    = path_.split('/');
    var plId    = segs[3];
    var trackId = segs[5];
    var d       = db();
    var pl      = findById(d.playlists, plId);
    if (!pl) { fail(res, 404, 'Playlist not found'); return; }
    pl.tracks    = pl.tracks.filter(function(x) { return x !== trackId; });
    pl.updatedAt = now();
    saveDB();
    ok(res, { playlistId: plId, trackId: trackId }, 'Track removed');
    return;
  }

  /* ── REORDER PLAYLIST ────────────────────────────────────── */
  if (/^\/api\/playlists\/[^/]+\/reorder$/.test(path_) && method === 'PATCH') {
    var plId = path_.split('/')[3];
    var d    = db();
    var pl   = findById(d.playlists, plId);
    if (!pl) { fail(res, 404, 'Playlist not found'); return; }

    body(req).then(function(buf) {
      var data = parseJSON(buf);
      if (!data || !Array.isArray(data.tracks)) { fail(res, 400, 'tracks[] required'); return; }
      pl.tracks    = data.tracks.filter(function(x) { return pl.tracks.indexOf(x) !== -1; });
      pl.updatedAt = now();
      saveDB();
      ok(res, pl, 'Reordered');
    }).catch(function() { fail(res, 400, 'Bad request'); });
    return;
  }

  /* ── SETTINGS GET ────────────────────────────────────────── */
  if (path_ === '/api/settings' && method === 'GET') {
    ok(res, db().settings); return;
  }

  /* ── SETTINGS PATCH ──────────────────────────────────────── */
  if (path_ === '/api/settings' && method === 'PATCH') {
    body(req).then(function(buf) {
      var data = parseJSON(buf);
      if (!data) { fail(res, 400, 'Invalid JSON'); return; }
      var d = db();
      ['volume','shuffle','repeat','lastTrackId','theme'].forEach(function(k) {
        if (data[k] !== undefined) d.settings[k] = data[k];
      });
      saveDB();
      ok(res, d.settings, 'Settings saved');
    }).catch(function() { fail(res, 400, 'Bad request'); });
    return;
  }

  /* ── SEARCH ──────────────────────────────────────────────── */
  if (path_ === '/api/search' && method === 'GET') {
    var q = (query.q || '').toLowerCase().trim();
    if (!q) { ok(res, { tracks: [], playlists: [] }); return; }
    var d = db();
    ok(res, {
      query: q,
      tracks: d.tracks.filter(function(t) {
        return (t.title  || '').toLowerCase().indexOf(q) !== -1
            || (t.artist || '').toLowerCase().indexOf(q) !== -1
            || (t.album  || '').toLowerCase().indexOf(q) !== -1;
      }).slice(0, 50),
      playlists: d.playlists.filter(function(p) {
        return (p.name || '').toLowerCase().indexOf(q) !== -1;
      }),
    });
    return;
  }

  /* ── STATS ───────────────────────────────────────────────── */
  if (path_ === '/api/stats' && method === 'GET') {
    var d    = db();
    var size = 0;
    try {
      fs.readdirSync(UPLOAD_DIR).forEach(function(f) {
        try { size += fs.statSync(path.join(UPLOAD_DIR, f)).size; } catch (e) { /* ignore */ }
      });
    } catch (e) { /* ignore */ }

    var amap = {};
    d.tracks.forEach(function(t) {
      if (t.artist) amap[t.artist] = (amap[t.artist] || 0) + 1;
    });
    var topA = Object.keys(amap)
      .map(function(k) { return { name: k, count: amap[k] }; })
      .sort(function(a, b) { return b.count - a.count; })
      .slice(0, 5);

    var mostP = d.tracks.slice()
      .sort(function(a, b) { return (b.playCount || 0) - (a.playCount || 0); })
      .slice(0, 5)
      .map(function(t) { return { id:t.id, title:t.title, artist:t.artist, playCount:t.playCount||0 }; });

    ok(res, {
      totalTracks:    d.tracks.length,
      totalPlaylists: d.playlists.length,
      totalSizeMB:    Math.round(size / 1048576 * 10) / 10,
      topArtists:     topA,
      mostPlayed:     mostP,
      lastAdded:      d.tracks.slice(-5).reverse().map(function(t) { return { id:t.id, title:t.title, artist:t.artist }; }),
    });
    return;
  }

  /* ── COVER IMAGES ───────────────────────────────────────── */
  if (path_.indexOf('/api/covers/') === 0) {
    var cfname = path.basename(path_);
    if (cfname.indexOf('..') !== -1) { fail(res, 400, 'Bad path'); return; }
    serveStatic(req, res, path.join(COVERS_DIR, cfname));
    return;
  }

  /* ── STATIC: /uploads/* direct access ───────────────────── */
  if (path_.indexOf('/uploads/') === 0) {
    var fname = path.basename(path_);
    if (fname.indexOf('..') !== -1) { fail(res, 400, 'Bad path'); return; }
    serveStatic(req, res, path.join(UPLOAD_DIR, fname));
    return;
  }

  /* ── STATIC: frontend files (SPA fallback) ───────────────── */
  if (path_.indexOf('/api/') !== 0) {
    var clean  = path.normalize(path_).replace(/^(\.\.[\\/])+/, '');
    var fp     = path.join(PUBLIC_DIR, clean);
    if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
      fp = path.join(PUBLIC_DIR, 'index.html');
    }
    serveStatic(req, res, fp);
    return;
  }

  fail(res, 404, 'Not found: ' + method + ' ' + path_);
}

/* ── SERVER ──────────────────────────────────────────────── */
var server = http.createServer(function(req, res) {
  var t0 = Date.now();
  try { router(req, res); }
  catch (e) {
    log('ERROR', e.message);
    if (!res.headersSent) {
      try { fail(res, 500, 'Server error'); } catch (e2) { /* ignore */ }
    }
  }
  res.on('finish', function() { accessLog(req.method, req.url, res.statusCode, Date.now() - t0); });
});

/* ── START ───────────────────────────────────────────────── */
server.listen(PORT, '0.0.0.0', function() {
  var nets = os.networkInterfaces();
  var IPs  = [];
  Object.keys(nets).forEach(function(k) {
    nets[k].forEach(function(n) {
      if (n.family === 'IPv4' && !n.internal) IPs.push(n.address);
    });
  });

  console.log('');
  console.log('  +--------------------------------------------------+');
  console.log('  |  Bloom Music Player  -  Running on Node ' + process.version + '  |');
  console.log('  +--------------------------------------------------+');
  console.log('');
  console.log('  Local:    http://localhost:' + PORT);
  IPs.forEach(function(ip) {
    console.log('  Network:  http://' + ip + ':' + PORT + '  (same WiFi)');
  });
  console.log('');
  console.log('  Files:    ' + UPLOAD_DIR);
  console.log('  Library:  ' + DB_FILE);
  console.log('');
  console.log('  Press Ctrl+C to stop');
  console.log('');

  // Auto-open browser — silent if it fails
  var url = 'http://localhost:' + PORT;
  var cmd = process.platform === 'win32'
    ? 'cmd /c start "" "' + url + '"'
    : process.platform === 'darwin'
      ? 'open "' + url + '"'
      : 'xdg-open "' + url + '"';
  try { cp.execSync(cmd, { stdio: 'ignore', timeout: 4000 }); }
  catch (e) { /* non-fatal */ }
});

/* ── GRACEFUL SHUTDOWN ───────────────────────────────────── */
process.on('SIGINT', function()  { console.log('\n  Saving...'); flushDB(); process.exit(0); });
process.on('SIGTERM', function() { flushDB(); process.exit(0); });
process.on('uncaughtException',  function(e) { log('ERROR', 'Uncaught: ' + e.message); });
process.on('unhandledRejection', function(r) { log('ERROR', 'Rejection: ' + (r && r.message ? r.message : r)); });
