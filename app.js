const SUPABASE_URL = 'https://nrlphccrgxchzkusywao.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_MfFsnz71qDpk1Xuq9LhsgQ_cU3Ug77y';
const { createClient } = window.supabase;
const db = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const $ = (id) => document.getElementById(id);
const video = $('driveVideo'), music = $('backgroundMusic');
let videoUrl = '', musicUrl = '', user = null, room = null, nickname = '', channel = null;
let applyingRemotePlayback = false, lastPlaybackWrite = 0, currentSceneId = null, currentVideoPath = null, currentMusicPath = null;
let remotePlaybackGuardUntil = 0, playbackHeartbeat = null, lastAppliedPlaybackAt = 0, playbackControllerId = null;
const seenMessageIds = new Set();
let messagePoller = null, realtimeReady = false;
let inviteTokenFromUrl = new URLSearchParams(window.location.search).get('invite');
let currentInviteUrl = '';
function makeInviteToken(){const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
async function createInvite(roomId){const token=makeInviteToken();const {error}=await db.rpc('set_room_invite',{p_room_id:roomId,p_token:token});if(error)throw error;currentInviteUrl=`${location.origin}${location.pathname}?invite=${encodeURIComponent(token)}`;return currentInviteUrl;}
const defaultDate = {title:'Midnight in the city',car:'BMW M4 · Night drive',destination:'A little surprise',heading:'Just you, me and the open road.',arrivalTitle:'A little surprise awaits us.',arrivalMessage:"We'll know we're there when the lights come into view."};
function status(message, error=false){$('roomStatus').textContent=message;$('roomStatus').style.color=error?'#f0a0a0':'#c7b5c2';}
function renderDate(d){$('dateTitle').textContent=d.title;$('carName').textContent=d.car;$('destination').textContent=d.destination;$('sceneHeading').textContent=d.heading;$('arrivalTitle').textContent=d.arrivalTitle;$('arrivalMessage').textContent=d.arrivalMessage;}
function getDateConfig(){return {title:$('editTitle').value,car:$('editCar').value,destination:$('editDestination').value,heading:$('editHeading').value,arrivalTitle:$('editArrivalTitle').value,arrivalMessage:$('editArrivalMessage').value};}
async function applySharedScene(row){if(!row)return;currentSceneId=row.id;currentVideoPath=row.video_path||null;currentMusicPath=row.music_path||null;if(row.date_config){renderDate({...defaultDate,...row.date_config});for(const [key,id] of Object.entries({title:'editTitle',car:'editCar',destination:'editDestination',heading:'editHeading',arrivalTitle:'editArrivalTitle',arrivalMessage:'editArrivalMessage'}))$(id).value=row.date_config[key]??defaultDate[key];}if(currentVideoPath){const {data,error}=await db.storage.from('date-media').createSignedUrl(currentVideoPath,86400);if(error)throw error;if(video.src!==data.signedUrl){const wasPlaying=!video.paused;const oldTime=video.currentTime;video.src=data.signedUrl;video.load();video.addEventListener('loadedmetadata',()=>{if(oldTime>0&&oldTime<video.duration)video.currentTime=oldTime;if(wasPlaying)video.play().catch(()=>{});},{once:true});}}if(currentMusicPath){const {data,error}=await db.storage.from('date-media').createSignedUrl(currentMusicPath,86400);if(error)throw error;if(music.src!==data.signedUrl){music.src=data.signedUrl;music.load();}}$('mediaStatus').textContent='Cloud media is shared with this room.';}
async function loadSharedScene(){const {data,error}=await db.from('scenes').select('*').eq('room_id',room.id).maybeSingle();if(error)throw error;if(data)await applySharedScene(data);else $('mediaStatus').textContent='No shared media yet. Add a video or song in Date editor.';}
function safeFileName(name){return name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g,'-').replace(/^-+|-+$/g,'').slice(-90)||'media-file';}
async function uploadRoomMedia(file,kind){if(!room)throw new Error('Create or join your private room first.');const ext=safeFileName(file.name);const path=`${room.id}/${kind}/${crypto.randomUUID()}-${ext}`;const {error}=await db.storage.from('date-media').upload(path,file,{cacheControl:'3600',upsert:false,contentType:file.type||undefined});if(error)throw error;return path;}
async function saveSharedScene(config,videoFile,musicFile){if(!room)throw new Error('Create or join your private room before uploading shared media.');let videoPath=currentVideoPath,musicPath=currentMusicPath;if(videoFile){$('mediaStatus').textContent='Uploading driving video to the cloud…';videoPath=await uploadRoomMedia(videoFile,'video');}if(musicFile){$('mediaStatus').textContent='Uploading music to the cloud…';musicPath=await uploadRoomMedia(musicFile,'music');}const payload={room_id:room.id,title:config.title,video_path:videoPath,music_path:musicPath,date_config:config};const {data,error}=await db.from('scenes').upsert(payload,{onConflict:'room_id'}).select('*').single();if(error)throw error;await applySharedScene(data);$('mediaStatus').textContent='Saved to the cloud. Gabi can access this media from her phone.';}
function showRoom(){ $('roomCard').hidden=true;$('driveCard').hidden=false;$('chatCard').hidden=false;$('arrivalCard').hidden=true;document.body.classList.add('room-active');$('roomPresence').textContent='Our private room'; }
async function ensureGuest(){const {data:{session},error}=await db.auth.getSession();if(error)throw error;if(session?.user){user=session.user;return;}const {data,error:signError}=await db.auth.signInAnonymously();if(signError)throw signError;user=data.user;}
async function enterRoom(roomId, roomCode, name){
if(channel){await db.removeChannel(channel);channel=null;}
if(messagePoller){clearInterval(messagePoller);messagePoller=null;}
seenMessageIds.clear();
room={id:roomId,room_code:roomCode};nickname=name;localStorage.setItem('old-drive-nickname',name);localStorage.setItem('old-drive-room',JSON.stringify({id:roomId,code:roomCode,nickname:name}));showRoom();await loadMessages();await loadSharedScene();subscribeRoom();status('Connected to your private room. Share the PIN with Gabi.');}
$('createRoomForm').addEventListener('submit',async e=>{e.preventDefault();const name=$('createNickname').value.trim(),internalPin=makeInviteToken();try{status('Creating your private room…');await ensureGuest();const {data,error}=await db.rpc('create_room',{p_nickname:name,p_pin:internalPin});if(error)throw error;const {data:roomData,error:lookupError}=await db.from('rooms').select('id,room_code').eq('room_code',data).single();if(lookupError)throw lookupError;await createInvite(roomData.id);await enterRoom(roomData.id,roomData.room_code,name);$('roomShare').hidden=false;status('Room created! Copy the private invitation link for Gabi.');}catch(err){status(err.message||'Could not create room.',true);}});
$('joinRoomForm').addEventListener('submit',async e=>{e.preventDefault();const name=$('joinNickname').value.trim();if(!inviteTokenFromUrl){status('Open the private invitation link Gabi sent you first.',true);return;}try{status('Joining your private room…');await ensureGuest();const {data,error}=await db.rpc('join_room_by_invite',{p_token:inviteTokenFromUrl,p_nickname:name});if(error)throw error;const {data:roomData,error:lookupError}=await db.from('rooms').select('id,room_code').eq('id',data).single();if(lookupError)throw lookupError;history.replaceState({},'',location.pathname);inviteTokenFromUrl=null;await enterRoom(roomData.id,roomData.room_code,name);}catch(err){status(err.message||'Could not join room.',true);}});
$('copyInvite').addEventListener('click',async()=>{try{if(!currentInviteUrl&&room)await createInvite(room.id);await navigator.clipboard.writeText(currentInviteUrl);$('inviteStatus').textContent='Invitation link copied. Send it to Gabi!';}catch(err){$('inviteStatus').textContent='Could not copy automatically. Try again or use your browser share option.';}});
$('inviteRoomButton').addEventListener('click',async()=>{try{if(!room)throw new Error('Join your room first.');const link=await createInvite(room.id);if(navigator.share){await navigator.share({title:'Our Little Drives',text:'Join my private drive with me ♡',url:link});}else{await navigator.clipboard.writeText(link);status('Invitation link copied. Send it to Gabi!');}}catch(err){if(err.name!=='AbortError')status(err.message||'Could not create invitation link.',true);}});
async function autoJoinInvitation(){
  if(!inviteTokenFromUrl)return;
  $('createRoomForm').hidden=true;
  $('joinRoomForm').hidden=true;
  $('roomCard').querySelector('.room-intro h2').textContent='Joining your little drive…';
  $('roomCard').querySelector('.room-intro p:not(.eyebrow)').textContent='Opening your private invitation.';
  try{
    status('Opening your private room…');
    await ensureGuest();
    const invitedName=localStorage.getItem('old-drive-nickname')||'Gabi';
    const {data,error}=await db.rpc('join_room_by_invite',{p_token:inviteTokenFromUrl,p_nickname:invitedName});
    if(error)throw error;
    const {data:roomData,error:lookupError}=await db.from('rooms').select('id,room_code').eq('id',data).single();
    if(lookupError)throw lookupError;
    history.replaceState({},'',location.pathname);
    inviteTokenFromUrl=null;
    await enterRoom(roomData.id,roomData.room_code,invitedName);
    status('You joined the private drive.');
  }catch(err){
    $('createRoomForm').hidden=true;
    $('joinRoomForm').hidden=false;
    $('joinRoomForm').querySelector('button[type=submit]').textContent='Try joining again';
    status(err.message||'This invitation could not be opened. Ask Deb to send a fresh link.',true);
  }
}
if(inviteTokenFromUrl){$('createRoomForm').hidden=true;$('joinRoomForm').hidden=true;$('roomStatus').textContent='Opening your private invitation…';}
async function loadMessages(){
const {data,error}=await db.from('messages').select('id,sender_id,nickname,content,created_at').eq('room_id',room.id).order('created_at',{ascending:true}).limit(100);
if(error)throw error;
$('messages').innerHTML='';
seenMessageIds.clear();
if(!data.length){
const empty=document.createElement('div');empty.className='system-message';empty.textContent='You both made it. This little drive is yours. ♡';$('messages').append(empty);
}
data.forEach(m=>{seenMessageIds.add(m.id);addMessage(m.content,m.sender_id===user.id,m.nickname,new Date(m.created_at),false);});
}
async function pollNewMessages(){
if(!room)return;
try{
const {data,error}=await db.from('messages').select('id,sender_id,nickname,content,created_at').eq('room_id',room.id).order('created_at',{ascending:false}).limit(50);
if(error)throw error;
(data||[]).reverse().forEach(m=>{
if(!seenMessageIds.has(m.id)){
seenMessageIds.add(m.id);
const empty=$('messages').querySelector('.system-message');if(empty)empty.remove();
addMessage(m.content,m.sender_id===user.id,m.nickname,new Date(m.created_at));
}
});
}catch(err){console.warn('Chat refresh fallback:',err.message);}
}
function addMessage(text,mine,who,time=new Date(),scroll=true){const item=document.createElement('div');item.className='message'+(mine?' mine':'');const name=document.createElement('span');name.className='who';name.textContent=who;const body=document.createElement('span');body.textContent=text;const stamp=document.createElement('time');stamp.textContent=time.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});item.append(name,body,stamp);$('messages').append(item);if(scroll)$('messages').scrollTop=$('messages').scrollHeight;}
$('chatForm').addEventListener('submit',async e=>{e.preventDefault();const content=$('messageInput').value.trim();if(!content||!room||!user)return;const sendButton=$('chatForm').querySelector('button[type=submit]');if(sendButton)sendButton.disabled=true;try{const {data,error}=await db.from('messages').insert({room_id:room.id,sender_id:user.id,nickname,content}).select('id,sender_id,nickname,content,created_at').single();if(error)throw error;
$('messageInput').value='';
if(!seenMessageIds.has(data.id)){seenMessageIds.add(data.id);const empty=$('messages').querySelector('.system-message');if(empty)empty.remove();addMessage(data.content,true,data.nickname,new Date(data.created_at));}
status('Message sent.');}catch(err){status(err.message||'Could not send message.',true);}finally{if(sendButton)sendButton.disabled=false;}});
$('heartButton').addEventListener('click',()=>{$('messageInput').value+='♡';$('messageInput').focus();});
function subscribeRoom(){
if(channel)db.removeChannel(channel);
realtimeReady=false;
channel=db.channel(`private-drive-${room.id}`)
.on('postgres_changes',{event:'INSERT',schema:'public',table:'messages',filter:`room_id=eq.${room.id}`},payload=>{
const m=payload.new;
if(m && !seenMessageIds.has(m.id)){
seenMessageIds.add(m.id);
const empty=$('messages').querySelector('.system-message');if(empty)empty.remove();
addMessage(m.content,m.sender_id===user.id,m.nickname,new Date(m.created_at));
}
})
.on('postgres_changes',{event:'*',schema:'public',table:'playback_state',filter:`room_id=eq.${room.id}`},payload=>applyPlayback(payload.new))
.on('postgres_changes',{event:'*',schema:'public',table:'scenes',filter:`room_id=eq.${room.id}`},payload=>{if(payload.new)applySharedScene(payload.new).catch(err=>status(err.message||'Could not load shared media.',true));})
.subscribe((state,err)=>{
console.log('Supabase realtime status:',state,err||'');
realtimeReady=state==='SUBSCRIBED';
if(realtimeReady) loadLatestPlayback();
if(state==='CHANNEL_ERROR'||state==='TIMED_OUT')status('Chat connected with backup refresh. Messages may take a few seconds.',true);
});
if(messagePoller)clearInterval(messagePoller);
messagePoller=setInterval(pollNewMessages,2500);
}
async function writePlayback(force=false){
  if(!room||!user||applyingRemotePlayback||Date.now()<remotePlaybackGuardUntil)return;
  const now=Date.now();
  if(!force&&now-lastPlaybackWrite<2500)return;
  lastPlaybackWrite=now;
  playbackControllerId=user.id;
  const payload={room_id:room.id,current_time_seconds:Number(video.currentTime||0),is_playing:!video.paused,updated_by:user.id,updated_at:new Date().toISOString()};
  const {error}=await db.from('playback_state').upsert(payload,{onConflict:'room_id'});
  if(error)console.warn('Playback sync:',error.message);
}
async function loadLatestPlayback(){
  if(!room)return;
  const {data,error}=await db.from('playback_state').select('*').eq('room_id',room.id).maybeSingle();
  if(error){console.warn('Could not load shared playback state:',error.message);return;}
  if(data)applyPlayback(data,true);
}
function applyPlayback(state,initial=false){
  if(!state||state.updated_by===user?.id||!video.src)return;
  if(video.readyState===0){video.addEventListener('loadedmetadata',()=>applyPlayback(state,initial),{once:true});return;}
  const stamp=state.updated_at?new Date(state.updated_at).getTime():Date.now();
  if(!initial&&stamp&&stamp<=lastAppliedPlaybackAt)return;
  lastAppliedPlaybackAt=Math.max(lastAppliedPlaybackAt,stamp||Date.now());
  playbackControllerId=state.updated_by||null;
  applyingRemotePlayback=true;
  remotePlaybackGuardUntil=Date.now()+1200;
  const ageSeconds=Math.max(0,Math.min(8,(Date.now()-(stamp||Date.now()))/1000));
  const target=Math.max(0,Number(state.current_time_seconds||0)+(state.is_playing?ageSeconds:0));
  const drift=target-(video.currentTime||0);
  // Avoid visible micro-seeks: gently vary playback speed for small drift,
  // and only perform a hard correction when the two players are clearly apart.
  if(state.is_playing){
    if(Math.abs(drift)>2.25){
      video.playbackRate=1;
      try{video.currentTime=target;}catch(e){console.warn('Could not sync seek:',e.message);}
    }else{
      video.playbackRate=Math.max(0.97,Math.min(1.03,1+drift*0.018));
    }
    video.play().then(()=>{$('videoOverlay').classList.add('hidden');}).catch(()=>{
      video.playbackRate=1;
      // Mobile browsers may require a tap before remote playback can start.
      $('videoOverlay').classList.remove('hidden');
    });
  }else{
    video.playbackRate=1;
    if(Math.abs(drift)>1.25){try{video.currentTime=target;}catch(e){console.warn('Could not sync seek:',e.message);}}
    video.pause();
    $('videoOverlay').classList.remove('hidden');
  }
  updatePlay();
  setTimeout(()=>{applyingRemotePlayback=false;},1000);
}
function startPlaybackHeartbeat(){
  if(playbackHeartbeat)clearInterval(playbackHeartbeat);
  playbackHeartbeat=setInterval(()=>{if(room&&!video.paused&&playbackControllerId===user?.id)writePlayback(false);},5000);
}
function leaveCurrentRoom(){
if(!confirm('Leave this room on this device? The room and its messages will remain available and can be rejoined using the PIN.'))return;
if(channel){db.removeChannel(channel);channel=null;}
if(playbackHeartbeat){clearInterval(playbackHeartbeat);playbackHeartbeat=null;}
if(messagePoller){clearInterval(messagePoller);messagePoller=null;}
room=null;nickname='';seenMessageIds.clear();localStorage.removeItem('old-drive-room');document.body.classList.remove('room-active');
$('roomCard').hidden=false;$('driveCard').hidden=true;$('chatCard').hidden=true;$('arrivalCard').hidden=true;
$('roomShare').hidden=true;$('messages').innerHTML='<div class="system-message">You both made it. This little drive is yours. ♡</div>';
status('You left the room on this device. The room itself was not deleted.');
}
$('leaveRoom').addEventListener('click',leaveCurrentRoom);
async function restoreRoom(){try{const saved=JSON.parse(localStorage.getItem('old-drive-room')||'null');if(!saved)return;await ensureGuest();const {data,error}=await db.from('rooms').select('id,room_code').eq('id',saved.id).single();if(error)throw error;const {error:memberError}=await db.from('room_members').select('room_id').eq('room_id',saved.id).eq('user_id',user.id).single();if(memberError){localStorage.removeItem('old-drive-room');return;}room=data;nickname=saved.nickname;showRoom();await loadMessages();await loadSharedScene();subscribeRoom();status(`Welcome back, ${nickname}. Connected to your private room.`);}catch(err){console.warn(err);status(inviteTokenFromUrl?'Private invitation detected. Enter your nickname to join.':'Ready. Create a room or open an invitation link.');}}
function togglePlay(){if(!video.src&&!video.querySelector('source').src){$('videoOverlay').classList.remove('hidden');alert('Open Date editor and add a driving video to preview your journey.');return;}if(video.paused){video.play().then(()=>{$('videoOverlay').classList.add('hidden');}).catch(()=>{});music.play().catch(()=>{});}else{video.playbackRate=1;video.pause();music.pause();$('videoOverlay').classList.remove('hidden');}updatePlay();writePlayback(true);}
function updatePlay(){const playing=!video.paused;$('playPause').textContent=playing?'Ⅱ':'▶';$('playButton').textContent=playing?'Ⅱ':'▶';}
$('playButton').addEventListener('click',togglePlay);$('playPause').addEventListener('click',togglePlay);video.addEventListener('play',()=>{updatePlay();writePlayback(true);});video.addEventListener('pause',()=>{updatePlay();writePlayback(true);});video.addEventListener('seeked',()=>writePlayback(true));video.addEventListener('timeupdate',()=>{const d=video.duration||0,t=video.currentTime||0;$('timeReadout').textContent=`${fmt(t)} / ${fmt(d)}`;$('seek').value=d?t/d*100:0;if(d&&t/d>.98){$('arrivalText').textContent='We made it ♡';$('videoOverlay').classList.remove('hidden');$('sceneHeading').textContent='We’re here, love.';}if(!video.paused&&Date.now()-lastPlaybackWrite>4000)writePlayback(false);});
$('seek').addEventListener('input',e=>{video.playbackRate=1;if(video.duration)video.currentTime=video.duration*e.target.value/100;});$('muteButton').addEventListener('click',()=>{music.muted=!music.muted;video.muted=music.muted;$('muteButton').textContent=music.muted?'♪̸':'♫';});$('fullscreenButton').addEventListener('click',()=>{const el=$('.video-wrap');if(el.requestFullscreen)el.requestFullscreen();});
function fmt(s){if(!Number.isFinite(s))return'00:00';return`${String(Math.floor(s/60)).padStart(2,'0')}:${String(Math.floor(s%60)).padStart(2,'0')}`;}
function openEditor(open){$('editor').classList.toggle('open',open);$('scrim').classList.toggle('show',open);$('editor').setAttribute('aria-hidden',String(!open));}$('editorToggle').addEventListener('click',()=>openEditor(true));$('closeEditor').addEventListener('click',()=>openEditor(false));$('scrim').addEventListener('click',()=>openEditor(false));
$('dateForm').addEventListener('submit',async e=>{e.preventDefault();const d=getDateConfig();const vf=$('editVideo').files[0],mf=$('editMusic').files[0];try{renderDate(d);localStorage.setItem('old-date-config',JSON.stringify(d));if(!room){$('mediaStatus').textContent='Create or join your private room before saving shared settings or media.';status('Join your private room first, then save the date.',true);return;}$('dateSaveButton').disabled=true;await saveSharedScene(d,vf,mf);$('editVideo').value='';$('editMusic').value='';openEditor(false);status('Your date and media are saved in the cloud.');}catch(err){status(err.message||'Could not save shared date.',true);$('mediaStatus').textContent=err.message||'Upload failed.';}finally{$('dateSaveButton').disabled=false;}});
$('resetDate').addEventListener('click',async()=>{renderDate(defaultDate);$('editTitle').value=defaultDate.title;$('editCar').value=defaultDate.car;$('editDestination').value=defaultDate.destination;$('editHeading').value=defaultDate.heading;$('editArrivalTitle').value=defaultDate.arrivalTitle;$('editArrivalMessage').value=defaultDate.arrivalMessage;$('editVideo').value='';$('editMusic').value='';localStorage.removeItem('old-date-config');$('mediaStatus').textContent='Demo text restored locally. Existing cloud media was not deleted.';});
try{const saved=JSON.parse(localStorage.getItem('old-date-config')||'null');if(saved){renderDate(saved);$('editTitle').value=saved.title;$('editCar').value=saved.car;$('editDestination').value=saved.destination;$('editHeading').value=saved.heading;$('editArrivalTitle').value=saved.arrivalTitle;$('editArrivalMessage').value=saved.arrivalMessage;}}catch(e){console.warn(e);}startPlaybackHeartbeat();if(inviteTokenFromUrl)autoJoinInvitation();else restoreRoom();
