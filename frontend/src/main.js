import { Preferences } from '@capacitor/preferences';
import { LocalNotifications } from '@capacitor/local-notifications';
import * as THREE from 'three';

let state = {
  serverUrl: '',
  speechRate: 0,
  volume: 1,
  memory: {},
  history: [],
  reminders: [],
  mode: 'idle' // idle | listening | speaking
};

const currentAudio = new Audio();
const statusText = document.getElementById('statusText');
const emotionBadge = document.getElementById('emotionBadge');
const transcriptBox = document.getElementById('transcriptBox');

// 1. Storage Load & Save
async function loadState() {
  const { value } = await Preferences.get({ key: 'borsha_state' });
  if (value) state = { ...state, ...JSON.parse(value) };
  document.getElementById('serverUrlInput').value = state.serverUrl;
  document.getElementById('rateSlider').value = state.speechRate;
  document.getElementById('rateLabel').textContent = `${state.speechRate >= 0 ? '+' : ''}${state.speechRate}%`;
  document.getElementById('volSlider').value = Math.round(state.volume * 100);
  document.getElementById('volLabel').textContent = `${Math.round(state.volume * 100)}%`;
  renderMemory();
  renderReminders();
}

async function saveState() {
  await Preferences.set({ key: 'borsha_state', value: JSON.stringify({
    serverUrl: state.serverUrl,
    speechRate: state.speechRate,
    volume: state.volume,
    memory: state.memory,
    history: state.history.slice(-20),
    reminders: state.reminders
  })});
}

// 2. 3D Sound Wave Visualizer
const container = document.getElementById('waveStage');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, (container.clientWidth || 320) / 240, 0.1, 100);
camera.position.z = 3.2;

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
renderer.setSize(container.clientWidth || 320, 240);
container.innerHTML = '';
container.appendChild(renderer.domElement);

const geo = new THREE.IcosahedronGeometry(1.05, 3);
const basePos = Float32Array.from(geo.attributes.position.array);
const mat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true });
const mesh = new THREE.Mesh(geo, mat);
scene.add(mesh);

let t = 0;
function animate3D() {
  const amp = state.mode === 'speaking' ? 0.22 : state.mode === 'listening' ? 0.14 : 0.04;
  const spd = state.mode === 'speaking' ? 0.14 : state.mode === 'listening' ? 0.09 : 0.03;
  mat.color.setHex(state.mode === 'listening' ? 0x818cf8 : 0x38bdf8);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const ix = i * 3;
    const bx = basePos[ix], by = basePos[ix + 1], bz = basePos[ix + 2];
    const wave = Math.sin(bx * 3 + t) * Math.cos(by * 3 + t) * amp;
    pos.array[ix] = bx + bx * wave;
    pos.array[ix + 1] = by + by * wave;
    pos.array[ix + 2] = bz + bz * wave;
  }
  pos.needsUpdate = true;
  mesh.rotation.y += spd * 0.25;
  mesh.rotation.x += spd * 0.1;

  t += spd;
  renderer.render(scene, camera);
  requestAnimationFrame(animate3D);
}
animate3D();

// 3. Send message to Backend (Gemini + Edge TTS)
async function askBorsha(text) {
  if (!text.trim()) return;
  if (!state.serverUrl) {
    statusText.textContent = 'সেটিংস থেকে Backend Server URL দিন।';
    return;
  }

  transcriptBox.innerHTML = `<strong>তুমি:</strong> ${text}<br><em>বর্ষা ভাবছে...</em>`;
  statusText.textContent = 'উত্তর তৈরি হচ্ছে...';

  try {
    const rateStr = `${state.speechRate >= 0 ? '+' : ''}${state.speechRate}%`;
    const res = await fetch(`${state.serverUrl.replace(/\/$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text,
        history: state.history,
        memory: state.memory,
        speechRate: rateStr
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Server Error');

    state.history.push({ role: 'user', text }, { role: 'model', text: data.reply });
    if (data.memoryUpdate?.key) {
      state.memory[data.memoryUpdate.key] = data.memoryUpdate.value;
      renderMemory();
    }
    await saveState();

    emotionBadge.textContent = data.emotion || 'স্বাভাবিক';
    transcriptBox.innerHTML = `<strong>বর্ষা:</strong> ${data.reply}`;

    if (data.audio) {
      currentAudio.src = data.audio;
      currentAudio.volume = state.volume;
      state.mode = 'speaking';
      statusText.textContent = 'বর্ষা কথা বলছে...';
      await currentAudio.play();
      currentAudio.onended = () => {
        state.mode = 'idle';
        statusText.textContent = 'কথা বলতে ট্যাপ করুন';
      };
    }
  } catch (err) {
    state.mode = 'idle';
    statusText.textContent = 'সংযোগ সমস্যা: ' + err.message;
  }
}

// 4. Voice Input
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = 'bn-BD';
  recognition.interimResults = false;

  recognition.onstart = () => {
    state.mode = 'listening';
    statusText.textContent = 'বর্ষা শুনছে...';
  };
  recognition.onresult = (e) => {
    const text = e.results[0][0].transcript;
    askBorsha(text);
  };
  recognition.onerror = () => {
    state.mode = 'idle';
    statusText.textContent = 'কণ্ঠস্বর শোনা যায়নি, আবার চেষ্টা করুন।';
  };
}

document.getElementById('waveStage').addEventListener('click', () => {
  if (state.mode === 'speaking') {
    currentAudio.pause();
    state.mode = 'idle';
    statusText.textContent = 'থামানো হয়েছে';
  } else if (recognition) {
    recognition.start();
  } else {
    statusText.textContent = 'এই ডিভাইসে সরাসরি ভয়েস ইনপুট সাপোর্ট নেই, লিখে পাঠান।';
  }
});

document.getElementById('sendBtn').addEventListener('click', () => {
  const input = document.getElementById('textInput');
  askBorsha(input.value);
  input.value = '';
});

// 5. Memory Management
function renderMemory() {
  const list = document.getElementById('memoryList');
  list.innerHTML = '';
  Object.entries(state.memory).forEach(([k, v]) => {
    const li = document.createElement('li');
    li.className = 'card-item';
    li.innerHTML = `<div><strong>${k}</strong><small>${v}</small></div><button class="danger-btn">মুছুন</button>`;
    li.querySelector('button').onclick = async () => {
      delete state.memory[k];
      await saveState();
      renderMemory();
    };
    list.appendChild(li);
  });
}

document.getElementById('addMemBtn').onclick = async () => {
  const k = document.getElementById('memKey').value.trim();
  const v = document.getElementById('memVal').value.trim();
  if (!k || !v) return;
  state.memory[k] = v;
  await saveState();
  renderMemory();
  document.getElementById('memKey').value = '';
  document.getElementById('memVal').value = '';
};

// 6. Local Notifications & Reminders
async function scheduleReminder(rem) {
  try {
    await LocalNotifications.requestPermissions();
    const [hour, minute] = rem.time.split(':').map(Number);
    await LocalNotifications.schedule({
      notifications: [{
        id: rem.id,
        title: 'বর্ষার রিমাইন্ডার',
        body: rem.title,
        schedule: { on: { hour, minute }, repeats: true }
      }]
    });
  } catch (e) {
    console.warn('Notification error:', e);
  }
}

function renderReminders() {
  const list = document.getElementById('reminderList');
  list.innerHTML = '';
  state.reminders.forEach((rem, idx) => {
    const li = document.createElement('li');
    li.className = 'card-item';
    li.innerHTML = `<div><strong>${rem.title}</strong><small>${rem.time} (${rem.active ? 'চালু' : 'বন্ধ'})</small></div>
      <div>
        <button class="secondary-btn toggle">${rem.active ? 'বিরতি' : 'চালু'}</button>
        <button class="danger-btn del">মুছুন</button>
      </div>`;
    li.querySelector('.toggle').onclick = async () => {
      rem.active = !rem.active;
      if (rem.active) await scheduleReminder(rem);
      else await LocalNotifications.cancel({ notifications: [{ id: rem.id }] }).catch(() => {});
      await saveState();
      renderReminders();
    };
    li.querySelector('.del').onclick = async () => {
      await LocalNotifications.cancel({ notifications: [{ id: rem.id }] }).catch(() => {});
      state.reminders.splice(idx, 1);
      await saveState();
      renderReminders();
    };
    list.appendChild(li);
  });
}

document.getElementById('addRemBtn').onclick = async () => {
  const title = document.getElementById('remTitle').value.trim();
  const time = document.getElementById('remTime').value;
  if (!title || !time) return;
  const rem = { id: Math.floor(Date.now() % 100000), title, time, active: true };
  state.reminders.push(rem);
  await scheduleReminder(rem);
  await saveState();
  renderReminders();
  document.getElementById('remTitle').value = '';
};

// 7. Tabs, Settings & Floating Widget
document.querySelectorAll('.bottom-nav button').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.bottom-nav button, .tab-content').forEach(el => el.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
  };
});

document.getElementById('saveSettingsBtn').onclick = async () => {
  state.serverUrl = document.getElementById('serverUrlInput').value.trim();
  state.speechRate = Number(document.getElementById('rateSlider').value);
  state.volume = Number(document.getElementById('volSlider').value) / 100;
  document.getElementById('rateLabel').textContent = `${state.speechRate >= 0 ? '+' : ''}${state.speechRate}%`;
  document.getElementById('volLabel').textContent = `${Math.round(state.volume * 100)}%`;
  await saveState();
  statusText.textContent = 'সেটিংস সেভ হয়েছে।';
};

document.getElementById('openWaBtn').onclick = () => window.open('whatsapp://send', '_blank');
document.getElementById('clearHistoryBtn').onclick = async () => {
  state.history = [];
  await saveState();
  transcriptBox.textContent = '';
};

const fw = document.getElementById('floatingWidget');
fw.addEventListener('touchmove', (e) => {
  const touch = e.touches[0];
  fw.style.left = `${touch.clientX - 26}px`;
  fw.style.top = `${touch.clientY - 26}px`;
  fw.style.right = 'auto';
  fw.style.bottom = 'auto';
});
fw.onclick = () => {
  document.querySelector('[data-tab="home"]').click();
  if (recognition) recognition.start();
};

loadState();
