/**
 * BLOOM MUSIC PLAYER — script.js (Backend Edition)
 * Connects to Node.js backend API.
 * Run: node server.js  →  open http://localhost:3000
 */
'use strict';

/* ── API CLIENT ─────────────────────────────────────── */
const api = {
  async get(p)       { return (await fetch(p)).json(); },
  async post(p,b)    { return (await fetch(p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)})).json(); },
  async patch(p,b)   { return (await fetch(p,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)})).json(); },
  async del(p)       { return (await fetch(p,{method:'DELETE'})).json(); },
  async upload(files){ const fd=new FormData();Array.from(files).forEach(f=>fd.append('files',f));return (await fetch('/api/tracks',{method:'POST',body:fd})).json(); },
};

/* ── STATE ───────────────────────────────────────────── */
const S = {
  tracks:[], currentId:null, currentIdx:-1,
  isPlaying:false, isShuffle:false, repeatMode:'none',
  volume:0.82, isMuted:false, prevVol:0.82,
  dragProg:false, dragVol:false,
  settingsTimer:null, searchTimer:null,
};

/* ── AUDIO ───────────────────────────────────────────── */
const audio = new Audio();
audio.preload = 'none';
let audioCtx, gainNode;

function initAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext||window.webkitAudioContext)();
  gainNode = audioCtx.createGain();
  gainNode.gain.value = S.volume;
  const src = audioCtx.createMediaElementSource(audio);
  src.connect(gainNode);
  gainNode.connect(audioCtx.destination);
}

/* ── DOM ─────────────────────────────────────────────── */
const $  = id  => document.getElementById(id);
const qs = sel => document.querySelector(sel);
const EL = {
  app:$('app'), fileInput:$('fileInput'), playlist:$('playlist'), queueCount:$('queueCount'),
  artwork:$('artwork'), artworkDefault:$('artworkDefault'), artworkImg:$('artworkImg'),
  songTitle:$('songTitle'), songArtist:$('songArtist'),
  progressTrack:$('progressTrack'), progressFill:$('progressFill'), progressThumb:$('progressThumb'),
  timeCurrent:$('timeCurrent'), timeTotal:$('timeTotal'),
  btnPlay:$('btnPlay'), iconPlay:$('iconPlay'), iconPause:$('iconPause'),
  btnPrev:$('btnPrev'), btnNext:$('btnNext'), btnShuffle:$('btnShuffle'), btnRepeat:$('btnRepeat'),
  btnMute:$('btnMute'), volIcon:$('volIcon'), volTrack:$('volTrack'), volFill:$('volFill'), volThumb:$('volThumb'),
  dropOverlay:$('dropOverlay'),
};

/* ── HELPERS ─────────────────────────────────────────── */
const fmt   = s => { if(!isFinite(s)||s<0)return'0:00'; const m=Math.floor(s/60),sec=Math.floor(s%60); return`${m}:${sec.toString().padStart(2,'0')}`; };
const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v));
const esc   = s => { const d=document.createElement('div');d.textContent=s;return d.innerHTML; };

/* ── TOAST ───────────────────────────────────────────── */
function toast(msg, type='info', ms=3200) {
  let w=$('toastWrap');
  if(!w){w=document.createElement('div');w.id='toastWrap';w.style.cssText='position:fixed;bottom:28px;left:50%;transform:translateX(-50%);z-index:9999;display:flex;flex-direction:column;gap:8px;align-items:center;pointer-events:none;';document.body.appendChild(w);}
  const c={info:{bg:'rgba(255,255,255,0.92)',bd:'rgba(200,180,170,0.3)',tx:'#5a4e48'},success:{bg:'rgba(240,255,245,0.95)',bd:'rgba(130,200,140,0.4)',tx:'#2d6e3e'},error:{bg:'rgba(255,245,245,0.95)',bd:'rgba(220,130,130,0.4)',tx:'#8b2c2c'},warning:{bg:'rgba(255,252,240,0.95)',bd:'rgba(220,180,80,0.4)',tx:'#7a5e1e'}}[type]||{bg:'rgba(255,255,255,0.92)',bd:'rgba(200,180,170,0.3)',tx:'#5a4e48'};
  const el=document.createElement('div');
  el.style.cssText=`background:${c.bg};border:1px solid ${c.bd};color:${c.tx};padding:10px 20px;border-radius:100px;font-family:var(--sans);font-size:0.82rem;font-weight:500;box-shadow:0 4px 20px rgba(140,100,90,0.15),0 1px 0 rgba(255,255,255,0.9) inset;backdrop-filter:blur(12px);opacity:0;transform:translateY(8px) scale(0.96);transition:opacity 0.25s ease,transform 0.25s ease;white-space:nowrap;pointer-events:auto;`;
  el.textContent=msg;w.appendChild(el);
  requestAnimationFrame(()=>{el.style.opacity='1';el.style.transform='translateY(0) scale(1)';});
  setTimeout(()=>{el.style.opacity='0';el.style.transform='translateY(4px) scale(0.97)';setTimeout(()=>el.remove(),300);},ms);
}

/* ── LOADING BAR ─────────────────────────────────────── */
function setLoading(on) {
  let el=$('loadBar');
  if(on&&!el){
    el=document.createElement('div');el.id='loadBar';
    el.style.cssText='position:fixed;top:0;left:0;right:0;height:2px;background:linear-gradient(90deg,var(--blush),var(--rose),var(--lavender));z-index:9998;border-radius:0 2px 2px 0;animation:loadBarAnim 1.2s ease-in-out infinite;';
    document.body.appendChild(el);
    if(!$('loadBarStyle')){const s=document.createElement('style');s.id='loadBarStyle';s.textContent='@keyframes loadBarAnim{0%{left:0;right:100%}50%{left:0;right:0}100%{left:100%;right:0;opacity:0}}';document.head.appendChild(s);}
  }
  if(!on&&el) el.remove();
}

/* ── EXTRA STYLES ────────────────────────────────────── */
function injectStyles() {
  if($('extraStyles')) return;
  const s=document.createElement('style');s.id='extraStyles';
  s.textContent=`
    .track-actions{display:flex;gap:4px;opacity:0;transition:opacity 0.18s;flex-shrink:0;}
    .track-item:hover .track-actions,.track-item.active .track-actions{opacity:1;}
    .track-like,.track-del{width:22px;height:22px;background:none;border:none;border-radius:50%;font-size:0.75rem;cursor:pointer;color:var(--text-light);display:flex;align-items:center;justify-content:center;transition:all 0.18s;line-height:1;padding:0;}
    .track-like:hover{color:var(--rose);transform:scale(1.2);}
    .track-like.liked{color:var(--rose);}
    .track-del:hover{color:#c05a5a;transform:scale(1.2);}
    .sidebar-stats{padding:10px 20px;border-top:1px solid rgba(200,180,170,0.18);font-size:0.68rem;color:var(--text-light);display:flex;gap:14px;flex-shrink:0;letter-spacing:0.03em;}
    .kb-hint{position:absolute;top:14px;right:14px;width:22px;height:22px;border-radius:50%;background:rgba(200,180,170,0.15);border:1px solid rgba(200,170,160,0.25);color:var(--text-light);font-size:0.68rem;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all 0.2s;font-family:var(--sans);}
    .kb-hint:hover{background:rgba(200,180,170,0.28);color:var(--text-mid);}
    .search-wrap{padding:0 20px 10px;border-bottom:1px solid rgba(200,180,170,0.15);flex-shrink:0;}
    .search-inner{position:relative;}
    .search-input{width:100%;padding:8px 10px 8px 30px;background:rgba(255,255,255,0.55);border:1px solid rgba(200,170,160,0.25);border-radius:10px;font-family:var(--sans);font-size:0.78rem;color:var(--text-dark);outline:none;transition:all 0.22s;}
    .search-input:focus{background:rgba(255,255,255,0.85);border-color:rgba(192,108,126,0.3);box-shadow:0 2px 10px rgba(160,100,100,0.1);}
    .search-icon{position:absolute;left:9px;top:50%;transform:translateY(-50%);opacity:0.38;pointer-events:none;}
    @keyframes songSlide{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
    .player{position:relative;}
  `;
  document.head.appendChild(s);
}

/* ── BUILD SEARCH ────────────────────────────────────── */
function buildSearch() {
  if($('searchInput')) return;
  const sidebar = qs('.sidebar');
  const header  = qs('.sidebar-header');
  if(!sidebar||!header) return;

  const wrap=document.createElement('div');wrap.className='search-wrap';
  wrap.innerHTML=`<div class="search-inner"><svg class="search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg><input class="search-input" id="searchInput" type="search" placeholder="Search songs, artists…"/></div>`;
  header.after(wrap);

  $('searchInput').addEventListener('input', e=>{
    clearTimeout(S.searchTimer);
    const q=e.target.value.trim().toLowerCase();
    S.searchTimer=setTimeout(()=>{
      const filtered = q ? S.tracks.filter(t=>(t.title||'').toLowerCase().includes(q)||(t.artist||'').toLowerCase().includes(q)||(t.album||'').toLowerCase().includes(q)) : S.tracks;
      renderPlaylist(filtered);
    },180);
  });
}

/* ── BUILD STATS ─────────────────────────────────────── */
function buildStats() {
  if($('sideStats')) return;
  const sidebar=qs('.sidebar');if(!sidebar) return;
  const div=document.createElement('div');div.className='sidebar-stats';div.id='sideStats';
  div.innerHTML='<span id="statTracks">— tracks</span><span id="statSize">— MB</span>';
  sidebar.appendChild(div);
}

async function refreshStats() {
  try {
    const r=await api.get('/api/stats');
    if(r.success){
      const t=$('statTracks'),s=$('statSize');
      if(t) t.textContent=`${r.data.totalTracks} tracks`;
      if(s) s.textContent=`${r.data.totalSizeMB} MB`;
    }
  } catch {}
}

/* ── BUILD KB HINT ───────────────────────────────────── */
function buildKbHint() {
  if($('kbHintBtn')) return;
  const player=qs('.player');if(!player) return;
  const btn=document.createElement('button');btn.id='kbHintBtn';btn.className='kb-hint';btn.title='Keyboard shortcuts';btn.textContent='?';
  player.appendChild(btn);
  btn.addEventListener('click',()=>toast('Space=Play  Alt+←/→=Prev/Next  ↑↓=Volume  M=Mute  S=Shuffle  R=Repeat  L=Like','info',5000));
}

/* ── LIBRARY ─────────────────────────────────────────── */
async function loadLibrary() {
  setLoading(true);
  try {
    const [tracksRes, settingsRes] = await Promise.all([
      api.get('/api/tracks?limit=500&sort=addedAt&order=desc'),
      api.get('/api/settings'),
    ]);
    if(tracksRes.success) {
      S.tracks = tracksRes.data.tracks;
      renderPlaylist(S.tracks);
      // Remove empty state if tracks exist
      if(S.tracks.length) { const es=$('emptyState');if(es)es.remove(); }
    }
    if(settingsRes.success) {
      const sv=settingsRes.data;
      S.isShuffle=sv.shuffle??false;
      S.repeatMode=sv.repeat??'none';
      S.volume=sv.volume??0.82;
      applyShuffleUI(); applyRepeatUI(); setVol(S.volume,false);
      if(sv.lastTrackId){
        const idx=S.tracks.findIndex(t=>t.id===sv.lastTrackId);
        if(idx>-1) loadTrack(idx,false);
      }
    }
    setTimeout(refreshStats,400);
  } catch(e) {
    console.error(e);
    toast('Cannot reach server — is server.js running?','error',7000);
  } finally { setLoading(false); }
}

/* ── UPLOAD ──────────────────────────────────────────── */
async function handleUpload(files) {
  const valid=Array.from(files).filter(f=>/\.(mp3|wav|ogg|flac|m4a|aac|opus)$/i.test(f.name));
  if(!valid.length){toast('No audio files found','warning');return;}
  toast(`Uploading ${valid.length} file${valid.length>1?'s':''}…`,'info',10000);
  setLoading(true);
  try {
    const r=await api.upload(valid);
    if(r.success){
      toast(`✓ ${r.data.length} track${r.data.length>1?'s':''} added`,'success');
      await loadLibrary();
      if(S.currentIdx===-1&&r.data.length){
        const idx=S.tracks.findIndex(t=>t.id===r.data[0].id);
        if(idx>-1) loadTrack(idx,true);
      }
    } else { toast(r.message||'Upload failed','error'); }
  } catch(e){ toast('Upload error — check server','error'); }
  finally { setLoading(false); }
}

/* ── PLAYLIST RENDER ─────────────────────────────────── */
function renderPlaylist(tracks) {
  EL.playlist.querySelectorAll('.track-item').forEach(el=>el.remove());
  if(!tracks.length){
    if(!$('emptyState')){
      const li=document.createElement('li');li.id='emptyState';li.className='pl-empty';
      li.innerHTML='<div class="empty-icon">♪</div><p>No songs yet.<br/>Click <strong>Add songs</strong> to start.</p>';
      EL.playlist.appendChild(li);
    }
    EL.queueCount.textContent='0'; return;
  }
  const es=$('emptyState');if(es)es.remove();

  tracks.forEach((track,i)=>{
    const li=document.createElement('li');
    li.className='track-item'+(track.id===S.currentId?' active':'');
    li.dataset.id=track.id; li.dataset.index=i;
    // Mini cover: show image if available, else generated gradient
    var coverStyle = '';
    if(track.coverUrl){
      coverStyle = 'background-image:url(' + track.coverUrl + ');background-size:cover;background-position:center;';
    } else {
      var h1 = strHash((track.title||'')+(track.artist||'')) % 360;
      var h2 = (h1+40) % 360;
      coverStyle = 'background:linear-gradient(135deg,'+hsl(h1,50,75)+','+hsl(h2,45,68)+');';
    }

    li.innerHTML=''+
      '<div class="track-num">'+(i+1)+'</div>'+
      '<div class="playing-anim" aria-hidden="true"><span></span><span></span><span></span></div>'+
      '<div class="track-mini-cover" style="'+coverStyle+'">'+
        (!track.coverUrl ? '<span class="track-mini-note">&#9835;</span>' : '')+
      '</div>'+
      '<div class="track-info">'+
        '<div class="track-title">'+esc(track.title||'Unknown')+'</div>'+
        '<div class="track-artist">'+esc(track.artist||'Unknown Artist')+'</div>'+
      '</div>'+
      '<div class="track-actions">'+
        '<button class="track-like'+(track.likedAt?' liked':'')+'" title="'+(track.likedAt?'Unlike':'Like')+'">'+(track.likedAt?'♥':'♡')+'</button>'+
        '<button class="track-del" title="Remove">✕</button>'+
      '</div>'+
      '<div class="track-dur">'+(track.duration?fmt(track.duration):'—')+'</div>';
    li.addEventListener('click',e=>{ if(e.target.closest('.track-actions'))return; loadTrack(i,true); });
    li.querySelector('.track-like').addEventListener('click',async e=>{
      e.stopPropagation();
      try{const r=await api.post(`/api/tracks/${track.id}/like`);
        if(r.success){track.likedAt=r.data.liked?new Date().toISOString():null;const b=li.querySelector('.track-like');b.textContent=r.data.liked?'♥':'♡';b.classList.toggle('liked',r.data.liked);toast(r.message,'success',1800);}
      }catch{toast('Could not update like','error');}
    });
    li.querySelector('.track-del').addEventListener('click',async e=>{
      e.stopPropagation();
      if(!confirm(`Remove "${track.title}"?`))return;
      try{const r=await api.del(`/api/tracks/${track.id}`);
        if(r.success){if(S.currentId===track.id){audio.pause();S.isPlaying=false;S.currentId=null;S.currentIdx=-1;resetPlayer();}S.tracks=S.tracks.filter(t=>t.id!==track.id);renderPlaylist(S.tracks);toast('Track removed','info',2000);refreshStats();}
      }catch{toast('Delete failed','error');}
    });
    EL.playlist.appendChild(li);
  });

  EL.queueCount.textContent=tracks.length;
  highlightActive();
}

function highlightActive() {
  EL.playlist.querySelectorAll('.track-item').forEach(el=>{
    const a=el.dataset.id===S.currentId;
    el.classList.toggle('active',a);
    el.classList.toggle('paused',a&&!S.isPlaying);
  });
  const a=EL.playlist.querySelector('.track-item.active');
  if(a) a.scrollIntoView({behavior:'smooth',block:'nearest'});
}

/* ── PLAYBACK ────────────────────────────────────────── */
function loadTrack(idx,autoplay=true) {
  if(idx<0||idx>=S.tracks.length) return;
  const track=S.tracks[idx];
  S.currentIdx=idx; S.currentId=track.id;
  audio.src=`/api/stream/${track.id}`;
  audio.load();
  animateSongInfo(track);
  applyArt(track.coverUrl, track);
  resetProgress();
  highlightActive();
  if(autoplay) doPlay(); else setPlayState(false);
  if(track.duration) EL.timeTotal.textContent=fmt(track.duration);
  syncSettings();
}

function doPlay() {
  initAudio();
  if(audioCtx?.state==='suspended') audioCtx.resume();
  audio.play().then(()=>{ S.isPlaying=true; setPlayState(true); })
    .catch(e=>{ S.isPlaying=false; setPlayState(false); if(e.name==='NotAllowedError') toast('Tap to allow playback','info'); else toast('Playback error','error'); });
}

function doPause(){ audio.pause(); S.isPlaying=false; setPlayState(false); syncSettings(); }

function togglePlay(){
  if(!S.tracks.length){ toast('Add songs first','info'); return; }
  if(S.currentIdx===-1){ loadTrack(0,true); return; }
  S.isPlaying ? doPause() : doPlay();
}

function next(){
  if(!S.tracks.length) return;
  let n = S.isShuffle ? Math.floor(Math.random()*S.tracks.length) : (S.currentIdx+1)%S.tracks.length;
  if(S.isShuffle&&S.tracks.length>1&&n===S.currentIdx) n=(n+1)%S.tracks.length;
  loadTrack(n,true);
}

function prev(){
  if(!S.tracks.length) return;
  if(audio.currentTime>3){ audio.currentTime=0; return; }
  loadTrack((S.currentIdx-1+S.tracks.length)%S.tracks.length,true);
}

function resetPlayer(){
  EL.songTitle.textContent='Bloom Player';
  EL.songArtist.textContent='Load a song to begin';
  EL.artworkImg.style.display='none';
  EL.artworkImg.src='';
  EL.artworkDefault.style.opacity='1';
  EL.artwork.classList.remove('playing');
  EL.app.removeAttribute('data-theme');
  resetProgress();
}

/* ── UI STATE ────────────────────────────────────────── */
function setPlayState(playing){
  EL.iconPlay.style.display =playing?'none':'inline';
  EL.iconPause.style.display=playing?'inline':'none';
  EL.artwork.classList.toggle('playing',playing);
  highlightActive();
}

function animateSongInfo(track){
  const player=qs('.player');
  player.classList.remove('song-change');
  void player.offsetWidth;
  player.classList.add('song-change');
  EL.songTitle.textContent =track.title||'Unknown';
  EL.songArtist.textContent=track.artist||'Unknown Artist';
}

function applyArt(url, track){
  if(url){
    // Cancel any previous load
    EL.artworkImg.onload  = null;
    EL.artworkImg.onerror = null;

    EL.artworkImg.onload = function(){
      EL.artworkDefault.style.opacity = '0';
      EL.artworkImg.style.opacity = '1';
      extractTheme(EL.artworkImg);
    };
    EL.artworkImg.onerror = function(){
      // Image failed — show generated gradient
      EL.artworkImg.style.display = 'none';
      EL.artworkDefault.style.opacity = '1';
      if(track) applyGeneratedArt(track);
    };

    EL.artworkImg.style.opacity = '0';
    EL.artworkImg.style.display = 'block';
    EL.artworkImg.src = url;
  } else {
    EL.artworkImg.style.display = 'none';
    EL.artworkDefault.style.opacity = '1';
    EL.app.removeAttribute('data-theme');
    // Show unique generated gradient for this track
    if(track) applyGeneratedArt(track);
  }
}

// Generate a unique, beautiful gradient based on track title+artist string
function applyGeneratedArt(track){
  var key   = (track.title || '') + (track.artist || '');
  var hue   = strHash(key) % 360;
  var hue2  = (hue + 40) % 360;
  var hue3  = (hue + 140) % 360;
  var svg   = EL.artworkDefault;

  // Update the SVG gradient colours
  var rg1 = svg.querySelector('#rg1');
  var rg2 = svg.querySelector('#rg2');
  if(rg1){
    rg1.querySelector('stop:first-child').setAttribute('stop-color', hsl(hue, 55, 78));
    rg1.querySelectorAll('stop')[1].setAttribute('stop-color', hsl(hue2, 50, 72));
    rg1.querySelector('stop:last-child').setAttribute('stop-color', hsl(hue3, 45, 68));
  }
  if(rg2){
    rg2.querySelector('stop:first-child').setAttribute('stop-color', hsl(hue, 70, 88));
  }

  // Apply matching theme
  var themes = ['warm','cool','sage'];
  EL.app.dataset.theme = themes[Math.floor(strHash(key) / 360) % themes.length];
}

function hsl(h, s, l){ return 'hsl('+h+','+s+'%,'+l+'%)'; }

function strHash(str){
  var h = 0;
  for(var i = 0; i < str.length; i++){
    h = ((h << 5) - h) + str.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h);
}

function extractTheme(img){
  try{
    const c=document.createElement('canvas');c.width=16;c.height=16;
    const cx=c.getContext('2d');cx.drawImage(img,0,0,16,16);
    const d=cx.getImageData(0,0,16,16).data;
    let r=0,g=0,b=0,n=0;
    for(let i=0;i<d.length;i+=4){r+=d[i];g+=d[i+1];b+=d[i+2];n++;}
    r/=n;g/=n;b/=n;
    EL.app.dataset.theme=g>r&&g>b?'sage':b>r&&b>g-10?'cool':'warm';
  }catch{}
}

function resetProgress(){
  EL.progressFill.style.width='0%'; EL.progressThumb.style.left='0%';
  EL.timeCurrent.textContent='0:00'; EL.timeTotal.textContent='0:00';
}

/* ── PROGRESS ────────────────────────────────────────── */
function updateProgress(){
  if(S.dragProg||!isFinite(audio.duration)||!audio.duration) return;
  const p=(audio.currentTime/audio.duration)*100;
  EL.progressFill.style.width=`${p}%`; EL.progressThumb.style.left=`${p}%`;
  EL.timeCurrent.textContent=fmt(audio.currentTime);
}

function progressFrac(e){
  const r=EL.progressTrack.getBoundingClientRect();
  return clamp(((e.clientX??e.touches?.[0]?.clientX)-r.left)/r.width,0,1);
}

function seekTo(f){
  if(!isFinite(audio.duration)) return;
  audio.currentTime=audio.duration*f;
  EL.progressFill.style.width=`${f*100}%`; EL.progressThumb.style.left=`${f*100}%`;
  EL.timeCurrent.textContent=fmt(audio.currentTime);
}

/* ── VOLUME ──────────────────────────────────────────── */
function setVol(v, sync=true){
  S.volume=clamp(v,0,1); audio.volume=S.isMuted?0:S.volume;
  if(gainNode) gainNode.gain.value=S.isMuted?0:S.volume;
  EL.volFill.style.width=`${S.volume*100}%`; EL.volThumb.style.left=`${S.volume*100}%`;
  updateVolIcon(); if(sync) syncSettings();
}

function toggleMute(){
  S.isMuted=!S.isMuted;
  if(!S.isMuted) S.volume=S.prevVol||0.82; else S.prevVol=S.volume;
  audio.volume=S.isMuted?0:S.volume;
  if(gainNode) gainNode.gain.value=S.isMuted?0:S.volume;
  updateVolIcon();
}

function updateVolIcon(){
  const v=S.isMuted?0:S.volume;
  EL.volIcon.innerHTML=v===0
    ?`<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none" opacity=".7"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>`
    :v<0.5
    ?`<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none" opacity=".7"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>`
    :`<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none" opacity=".7"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/>`;
}

function volFrac(e){
  const r=EL.volTrack.getBoundingClientRect();
  return clamp(((e.clientX??e.touches?.[0]?.clientX)-r.left)/r.width,0,1);
}

/* ── SHUFFLE / REPEAT ────────────────────────────────── */
function toggleShuffle(){ S.isShuffle=!S.isShuffle; applyShuffleUI(); syncSettings(); toast(S.isShuffle?'Shuffle on':'Shuffle off','info',1500); }
function applyShuffleUI(){ EL.btnShuffle.classList.toggle('active',S.isShuffle); }

function cycleRepeat(){
  const m=['none','one','all']; S.repeatMode=m[(m.indexOf(S.repeatMode)+1)%m.length]; applyRepeatUI(); syncSettings();
  toast({none:'Repeat off',one:'Repeat one',all:'Repeat all'}[S.repeatMode],'info',1500);
}
function applyRepeatUI(){
  EL.btnRepeat.classList.toggle('active',S.repeatMode!=='none');
  let b=EL.btnRepeat.querySelector('.rb');
  if(S.repeatMode==='one'){ if(!b){b=document.createElement('span');b.className='rb';b.style.cssText='position:absolute;top:1px;right:1px;font-size:0.42rem;font-weight:700;color:var(--rose);line-height:1;pointer-events:none;';EL.btnRepeat.style.position='relative';EL.btnRepeat.appendChild(b);}b.textContent='1';}
  else if(b) b.remove();
}

/* ── SETTINGS SYNC ───────────────────────────────────── */
function syncSettings(){
  clearTimeout(S.settingsTimer);
  S.settingsTimer=setTimeout(async()=>{
    try{ await api.patch('/api/settings',{volume:S.volume,shuffle:S.isShuffle,repeat:S.repeatMode,lastTrackId:S.currentId}); }catch{}
  },800);
}

/* ── AUDIO EVENTS ────────────────────────────────────── */
audio.addEventListener('timeupdate', updateProgress);
audio.addEventListener('loadedmetadata', ()=>{
  EL.timeTotal.textContent=fmt(audio.duration);
  const t=S.tracks[S.currentIdx];
  if(t&&(!t.duration||Math.abs(t.duration-audio.duration)>0.5)){
    api.patch(`/api/tracks/${t.id}`,{duration:audio.duration}).then(r=>{ if(r.success&&t) t.duration=audio.duration; }).catch(()=>{});
  }
});
audio.addEventListener('ended',()=>{
  if(S.repeatMode==='one'){audio.currentTime=0;doPlay();}
  else if(S.repeatMode==='all'||S.currentIdx<S.tracks.length-1||S.isShuffle) next();
  else { S.isPlaying=false; setPlayState(false); }
});
audio.addEventListener('error',()=>{ if(S.tracks.length>1){toast('Skipping track','warning',1500);setTimeout(next,600);}else toast('Playback error','error'); });
audio.addEventListener('waiting', ()=>setLoading(true));
audio.addEventListener('canplay', ()=>setLoading(false));
audio.addEventListener('playing', ()=>setLoading(false));

/* ── EVENTS ──────────────────────────────────────────── */
EL.btnPlay.addEventListener('click',togglePlay);
EL.btnNext.addEventListener('click',next);
EL.btnPrev.addEventListener('click',prev);
EL.btnShuffle.addEventListener('click',toggleShuffle);
EL.btnRepeat.addEventListener('click',cycleRepeat);
EL.btnMute.addEventListener('click',toggleMute);

// Progress
EL.progressTrack.addEventListener('mousedown',e=>{S.dragProg=true;EL.progressTrack.classList.add('dragging');seekTo(progressFrac(e));document.body.style.userSelect='none';});
EL.progressTrack.addEventListener('click',e=>seekTo(progressFrac(e)));
EL.progressTrack.addEventListener('keydown',e=>{
  if(!isFinite(audio.duration))return;
  const st=audio.duration*0.02;
  if(e.key==='ArrowRight'){audio.currentTime=clamp(audio.currentTime+st,0,audio.duration);e.preventDefault();}
  if(e.key==='ArrowLeft') {audio.currentTime=clamp(audio.currentTime-st,0,audio.duration);e.preventDefault();}
});

// Volume
EL.volTrack.addEventListener('mousedown',e=>{S.dragVol=true;setVol(volFrac(e));document.body.style.userSelect='none';});
EL.volTrack.addEventListener('click',e=>setVol(volFrac(e)));
EL.volTrack.addEventListener('wheel',e=>{e.preventDefault();setVol(S.volume+(e.deltaY<0?0.04:-0.04));},{passive:false});

// Global drag
document.addEventListener('mousemove',e=>{if(S.dragProg)seekTo(progressFrac(e));if(S.dragVol)setVol(volFrac(e));});
document.addEventListener('mouseup',()=>{S.dragProg=false;S.dragVol=false;EL.progressTrack.classList.remove('dragging');document.body.style.userSelect='';});

// Touch
EL.progressTrack.addEventListener('touchstart',e=>{S.dragProg=true;EL.progressTrack.classList.add('dragging');seekTo(progressFrac(e));},{passive:true});
document.addEventListener('touchmove',e=>{if(S.dragProg)seekTo(progressFrac(e));if(S.dragVol)setVol(volFrac(e));},{passive:true});
document.addEventListener('touchend',()=>{S.dragProg=false;S.dragVol=false;EL.progressTrack.classList.remove('dragging');});

// File input
EL.fileInput.addEventListener('change',e=>{if(e.target.files.length)handleUpload(e.target.files);e.target.value='';});

// Drag & drop
let dc=0;
document.addEventListener('dragenter',e=>{e.preventDefault();dc++;EL.dropOverlay.classList.add('active');});
document.addEventListener('dragleave',()=>{dc--;if(!dc)EL.dropOverlay.classList.remove('active');});
document.addEventListener('dragover',e=>e.preventDefault());
document.addEventListener('drop',e=>{e.preventDefault();dc=0;EL.dropOverlay.classList.remove('active');const f=Array.from(e.dataTransfer.files).filter(f=>/\.(mp3|wav|ogg|flac|m4a|aac|opus)$/i.test(f.name));if(f.length)handleUpload(f);else toast('Only audio files supported','warning');});

// Keyboard
document.addEventListener('keydown',e=>{
  if(['INPUT','TEXTAREA'].includes(document.activeElement.tagName))return;
  if(document.activeElement===EL.progressTrack)return;
  const t=S.tracks[S.currentIdx];
  switch(e.code){
    case'Space': e.preventDefault(); togglePlay(); break;
    case'ArrowRight': if(e.altKey){e.preventDefault();next();} break;
    case'ArrowLeft':  if(e.altKey){e.preventDefault();prev();} break;
    case'ArrowUp':   e.preventDefault(); setVol(S.volume+0.05); break;
    case'ArrowDown': e.preventDefault(); setVol(S.volume-0.05); break;
    case'KeyM': toggleMute(); break;
    case'KeyS': toggleShuffle(); break;
    case'KeyR': cycleRepeat(); break;
    case'KeyL':
      if(t){ api.post(`/api/tracks/${t.id}/like`).then(r=>{
        if(r.success){t.likedAt=r.data.liked?new Date().toISOString():null;toast(r.message,'success',1800);
          const li=EL.playlist.querySelector(`[data-id="${t.id}"]`);
          if(li){const b=li.querySelector('.track-like');if(b){b.textContent=r.data.liked?'♥':'♡';b.classList.toggle('liked',r.data.liked);}}
        }
      }).catch(()=>{}); }
      break;
  }
});

// Animation loop
(function loop(){requestAnimationFrame(loop);updateProgress();})();

/* ── INIT ────────────────────────────────────────────── */
async function init(){
  injectStyles();
  buildSearch();
  buildStats();
  buildKbHint();
  setVol(S.volume,false);
  updateVolIcon();
  await loadLibrary();

  console.log('%c 🌸 Bloom Player ','background:#f0c5b8;color:#3d3530;font-weight:600;padding:4px 10px;border-radius:8px;');
  console.log('%c /api/tracks  /api/playlists  /api/stream/:id  /api/stats ','color:#b0a49e');
  console.log('%c Space=Play  Alt+←/→=Skip  ↑↓=Vol  M=Mute  S=Shuffle  R=Repeat  L=Like ','color:#c9bfe8');
}

init();
