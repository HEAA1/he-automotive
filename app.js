const localVideo = document.getElementById('localVideo');
const remoteVideo = document.getElementById('remoteVideo');
const statusEl = document.getElementById('status');

const roomInput = document.getElementById('roomInput');
const joinBtn = document.getElementById('joinBtn');
const callBtn = document.getElementById('callBtn');

const startBtn = document.getElementById('startBtn');
const toggleMicBtn = document.getElementById('toggleMicBtn');
const toggleCamBtn = document.getElementById('toggleCamBtn');
const hangupBtn = document.getElementById('hangupBtn');

const rtcConfig = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'turn:openrelay.inc:3478', username: 'user', credential: 'or_fc9BblhBd3E4xR3j85pCczxRDnA4_zQN' }
  ]
};

let localStream = null;
let peerConnection = null;
let socket = new WebSocket("wss://he-automotive.onrender.com");
let micEnabled = true;
let camEnabled = true;
let isJoined = false;

function setStatus(message) {
  statusEl.textContent = message;
}

function sendSignal(payload) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

async function startMedia() {
  if (localStream) return true;

  try {
    setStatus('Fordere Zugriff auf Kamera und Mikrofon an...');
    localStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: true
    });

    localVideo.srcObject = localStream;
    setStatus('Kamera und Mikrofon sind aktiv.');

    startBtn.disabled = true;
    toggleMicBtn.disabled = false;
    toggleCamBtn.disabled = false;
    hangupBtn.disabled = false;

    if (isJoined) {
      callBtn.disabled = false;
    }
    return true;
  } catch (error) {
    console.error('Fehler bei Medienzugriff:', error);
    setStatus('Zugriff auf Kamera/Mikrofon fehlgeschlagen. Bitte Berechtigungen prüfen.');
    return false;
  }
}

function createPeerConnection() {
  if (peerConnection) return peerConnection;

  const pc = new RTCPeerConnection(rtcConfig);

  if (localStream) {
    localStream.getTracks().forEach((track) => {
      pc.addTrack(track, localStream);
    });
  }

  pc.ontrack = (event) => {
    const [remoteStream] = event.streams;
    if (remoteStream) {
      remoteVideo.srcObject = remoteStream;
      setStatus('Verbunden mit anderem Teilnehmer!');
    }
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      sendSignal({
        type: 'candidate',
        candidate: event.candidate
      });
    }
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
      setStatus('Verbindung unterbrochen.');
      closePeerConnection();
    }
  };

  peerConnection = pc;
  return pc;
}

function closePeerConnection() {
  if (peerConnection) {
    peerConnection.ontrack = null;
    peerConnection.onicecandidate = null;
    peerConnection.onconnectionstatechange = null;
    peerConnection.close();
    peerConnection = null;
  }
  remoteVideo.srcObject = null;
}

function connectSignaling(roomName) {
  if (socket) {
    socket.close();
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(`${protocol}//${window.location.host}`);

  socket.onopen = () => {
    socket.send(JSON.stringify({ type: 'join', room: roomName }));
  };

  socket.onmessage = async (event) => {
    const data = JSON.parse(event.data);

    if (data.type === 'joined') {
      isJoined = true;
      roomInput.disabled = true;
      joinBtn.disabled = true;
      if (localStream) {
        callBtn.disabled = false;
      }
      setStatus(`Im Raum "${data.room}" (${data.peers}/2 Teilnehmer). Warte auf Partner oder klicke "Anrufen".`);
    } else if (data.type === 'full') {
      setStatus('Dieser Raum ist bereits voll (max. 2 Teilnehmer).');
    } else if (data.type === 'peer-joined') {
      setStatus('Anderer Teilnehmer ist beigetreten! Du kannst jetzt "Anrufen" klicken.');
      if (localStream) {
        callBtn.disabled = false;
      }
    } else if (data.type === 'offer') {
      const hasMedia = await startMedia();
      if (!hasMedia) return;

      const pc = createPeerConnection();
      await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendSignal({ type: 'answer', answer });
      setStatus('Anruf angenommen – Verbindung wird aufgebaut...');
    } else if (data.type === 'answer') {
      if (!peerConnection) return;
      await peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer));
      setStatus('Antwort erhalten – Verbindung wird aufgebaut...');
    } else if (data.type === 'candidate') {
      if (peerConnection && data.candidate) {
        try {
          await peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate));
        } catch (err) {
          console.error('ICE-Candidate Fehler:', err);
        }
      }
    } else if (data.type === 'peer-left') {
      setStatus('Der andere Teilnehmer hat den Raum verlassen.');
      closePeerConnection();
    }
  };

  socket.onerror = () => {
    setStatus('Verbindung zum Signaling-Server fehlgeschlagen.');
  };
}

async function joinRoom() {
  const roomName = roomInput.value.trim();
  if (!roomName) {
    setStatus('Bitte zuerst einen Raumnamen eingeben.');
    return;
  }
  await startMedia();
  connectSignaling(roomName);
}

async function startCall() {
  const hasMedia = await startMedia();
  if (!hasMedia) return;

  const pc = createPeerConnection();
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  sendSignal({ type: 'offer', offer });
  setStatus('Rufe anderen Teilnehmer an...');
}

function toggleMic() {
  if (!localStream) return;
  micEnabled = !micEnabled;
  localStream.getAudioTracks().forEach((track) => {
    track.enabled = micEnabled;
  });
  toggleMicBtn.textContent = micEnabled ? 'Mikro aus' : 'Mikro an';
}

function toggleCam() {
  if (!localStream) return;
  camEnabled = !camEnabled;
  localStream.getVideoTracks().forEach((track) => {
    track.enabled = camEnabled;
  });
  toggleCamBtn.textContent = camEnabled ? 'Kamera aus' : 'Kamera an';
}

function hangUp() {
  sendSignal({ type: 'peer-left' });
  closePeerConnection();

  if (localStream) {
    localStream.getTracks().forEach((track) => track.stop());
    localStream = null;
  }
  localVideo.srcObject = null;

  if (socket) {
    socket.close();
    socket = null;
  }

  isJoined = false;
  roomInput.disabled = false;
  joinBtn.disabled = false;
  callBtn.disabled = true;

  micEnabled = true;
  camEnabled = true;
  toggleMicBtn.textContent = 'Mikro aus';
  toggleCamBtn.textContent = 'Kamera aus';

  startBtn.disabled = false;
  toggleMicBtn.disabled = true;
  toggleCamBtn.disabled = true;
  hangupBtn.disabled = true;

  setStatus('Anruf beendet.');
}

joinBtn.addEventListener('click', joinRoom);
callBtn.addEventListener('click', startCall);
startBtn.addEventListener('click', startMedia);
toggleMicBtn.addEventListener('click', toggleMic);
toggleCamBtn.addEventListener('click', toggleCam);
hangupBtn.addEventListener('click', hangUp);
