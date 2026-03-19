const STORAGE_KEY = "med-reminder-app-v1";
const ALERT_WINDOW_MINUTES = 1;

const medicineForm = document.getElementById("medicineForm");
const medicineList = document.getElementById("medicineList");
const emptyState = document.getElementById("emptyState");
const alertsList = document.getElementById("alertsList");
const nextReminder = document.getElementById("nextReminder");
const nextReminderMeta = document.getElementById("nextReminderMeta");
const testAlarmButton = document.getElementById("testAlarmButton");
const enableNotificationsButton = document.getElementById("enableNotificationsButton");
const historyList = document.getElementById("historyList");
const medicineCardTemplate = document.getElementById("medicineCardTemplate");
const alertTemplate = document.getElementById("alertTemplate");
const historyTemplate = document.getElementById("historyTemplate");

let medicines = loadMedicines();
let activeAlertKeys = new Set();
let audioContext;
let serviceWorkerRegistration;
let alarmLoopId = null;
let activeOscillators = [];
const snoozedAlerts = new Map();

registerServiceWorker();
render();
checkAlerts();
setInterval(checkAlerts, 30000);

medicineForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const formData = new FormData(medicineForm);
  const times = String(formData.get("medicineTimes") || "")
    .split(",")
    .map((time) => time.trim())
    .filter(Boolean);

  if (!times.length || times.some((time) => !/^\d{2}:\d{2}$/.test(time))) {
    window.alert("Use horarios no formato 08:00, 14:00, 20:00.");
    return;
  }

  const medicine = {
    id: crypto.randomUUID(),
    name: String(formData.get("medicineName") || "").trim(),
    dose: String(formData.get("medicineDose") || "").trim(),
    notes: String(formData.get("medicineNotes") || "").trim(),
    caregiverMode: Boolean(formData.get("caregiverMode")),
    times,
    takenLog: {}
  };

  medicines.push(medicine);
  persistMedicines();
  medicineForm.reset();
  render();
});

testAlarmButton.addEventListener("click", () => {
  startAlarmLoop();
  window.alert("Alarme sonoro continuo ativado. Use 'Silenciar 5 min' ou marque como tomado para encerrar.");
});

enableNotificationsButton.addEventListener("click", async () => {
  const granted = await requestNotificationPermission();

  if (granted) {
    window.alert("Notificacoes ativadas neste aparelho.");
  } else {
    window.alert("O navegador nao liberou notificacoes. Ainda assim o painel e o som local continuam funcionando.");
  }
});

updateNotificationButton();

function loadMedicines() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function persistMedicines() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(medicines));
}

function render() {
  medicineList.innerHTML = "";
  emptyState.style.display = medicines.length ? "none" : "block";

  medicines.forEach((medicine) => {
    const fragment = medicineCardTemplate.content.cloneNode(true);
    const card = fragment.querySelector(".medicine-card");
    const title = fragment.querySelector(".medicine-title");
    const dose = fragment.querySelector(".medicine-dose");
    const notes = fragment.querySelector(".medicine-notes");
    const scheduleList = fragment.querySelector(".schedule-list");
    const deleteButton = fragment.querySelector(".delete-button");

    title.textContent = medicine.name;
    dose.textContent = medicine.dose;
    notes.textContent = medicine.notes || "Sem observacoes.";

    medicine.times.forEach((time) => {
      const row = document.createElement("div");
      row.className = "schedule-row";

      const timeNode = document.createElement("div");
      timeNode.className = "schedule-time";
      timeNode.textContent = time;

      const status = document.createElement("div");
      status.className = "schedule-status";
      status.innerHTML = `<strong>${medicine.caregiverMode ? "Idoso + cuidadora" : "Lembrete pessoal"}</strong>${medicine.notes || "Horario programado."}`;

      const action = document.createElement("button");
      const taken = isTakenToday(medicine, time);
      action.className = `taken-pill ${taken ? "done" : "pending"}`;
      action.type = "button";
      action.textContent = taken ? "Tomado" : "Marcar como tomado";
      action.addEventListener("click", () => markTaken(medicine.id, time));

      row.append(timeNode, status, action);
      scheduleList.appendChild(row);
    });

    deleteButton.addEventListener("click", () => {
      medicines = medicines.filter((item) => item.id !== medicine.id);
      persistMedicines();
      render();
    });

    medicineList.appendChild(card);
  });

  renderNextReminder();
  renderAlerts();
  renderHistory();
  updateNotificationButton();
}

function todayKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isTakenToday(medicine, time) {
  return medicine.takenLog?.[todayKey()]?.includes(time);
}

function markTaken(medicineId, time) {
  medicines = medicines.map((medicine) => {
    if (medicine.id !== medicineId) {
      return medicine;
    }

    const key = todayKey();
    const current = medicine.takenLog?.[key] || [];
    if (!current.includes(time)) {
      return {
        ...medicine,
        takenLog: {
          ...medicine.takenLog,
          [key]: [...current, time]
        }
      };
    }

    return medicine;
  });

  const alertKey = `${medicineId}-${time}-${todayKey()}`;
  activeAlertKeys.delete(alertKey);
  snoozedAlerts.delete(alertKey);
  persistMedicines();
  render();
  syncAlarmLoop();
}

function getUpcomingSchedules() {
  const schedules = [];

  medicines.forEach((medicine) => {
    medicine.times.forEach((time) => {
      const [hours, minutes] = time.split(":").map(Number);
      const date = new Date();
      date.setHours(hours, minutes, 0, 0);

      schedules.push({
        medicineId: medicine.id,
        name: medicine.name,
        dose: medicine.dose,
        time,
        date,
        caregiverMode: medicine.caregiverMode,
        taken: isTakenToday(medicine, time)
      });
    });
  });

  return schedules
    .filter((schedule) => !schedule.taken)
    .sort((a, b) => a.date - b.date);
}

function renderNextReminder() {
  const upcoming = getUpcomingSchedules()[0];

  if (!upcoming) {
    nextReminder.textContent = "Nenhum lembrete pendente";
    nextReminderMeta.textContent = medicines.length
      ? "Todos os horarios de hoje ja foram marcados ou passaram."
      : "Cadastre o primeiro remedio para ativar os avisos.";
    return;
  }

  const now = new Date();
  const overdue = upcoming.date < now;

  nextReminder.textContent = `${upcoming.time} • ${upcoming.name}`;
  nextReminderMeta.textContent = `${overdue ? "Atrasado" : "Proximo horario"} • ${upcoming.dose}${upcoming.caregiverMode ? " • cuidadora avisada" : ""}`;
}

function checkAlerts() {
  const now = new Date();

  medicines.forEach((medicine) => {
    medicine.times.forEach((time) => {
      const alertKey = `${medicine.id}-${time}-${todayKey()}`;

      if (isTakenToday(medicine, time)) {
        activeAlertKeys.delete(alertKey);
        snoozedAlerts.delete(alertKey);
        return;
      }

      const [hours, minutes] = time.split(":").map(Number);
      const dueDate = new Date();
      dueDate.setHours(hours, minutes, 0, 0);

      const diffMinutes = (dueDate - now) / 60000;
      const isDue = diffMinutes <= ALERT_WINDOW_MINUTES;
      const snoozedUntil = snoozedAlerts.get(alertKey);
      const isSnoozed = snoozedUntil && snoozedUntil > now.getTime();

      if (isDue && !activeAlertKeys.has(alertKey)) {
        activeAlertKeys.add(alertKey);
        sendBrowserNotification(medicine, time);
      }

      if (isDue && isSnoozed) {
        return;
      }
    });
  });

  renderAlerts();
  renderNextReminder();
  syncAlarmLoop();
}

function renderAlerts() {
  const dueItems = medicines.flatMap((medicine) =>
    medicine.times
      .filter((time) => activeAlertKeys.has(`${medicine.id}-${time}-${todayKey()}`))
      .map((time) => ({
        medicineId: medicine.id,
        name: medicine.name,
        dose: medicine.dose,
        time,
        caregiverMode: medicine.caregiverMode
      }))
  );

  alertsList.innerHTML = "";

  if (!dueItems.length) {
    alertsList.innerHTML = '<p class="empty-alert">Sem alarmes no momento.</p>';
    return;
  }

  dueItems.forEach((item) => {
    const fragment = alertTemplate.content.cloneNode(true);
    const title = fragment.querySelector(".alert-title");
    const meta = fragment.querySelector(".alert-meta");
    const button = fragment.querySelector(".alert-action");
    const snoozeButton = fragment.querySelector(".alert-snooze");
    const alertKey = `${item.medicineId}-${item.time}-${todayKey()}`;
    const snoozedUntil = snoozedAlerts.get(alertKey);

    title.textContent = `${item.time} • ${item.name}`;
    meta.textContent = `${item.dose}${item.caregiverMode ? " • alerta para cuidadora" : ""}${snoozedUntil && snoozedUntil > Date.now() ? " • silenciado por 5 min" : ""}`;
    button.addEventListener("click", () => markTaken(item.medicineId, item.time));
    snoozeButton.addEventListener("click", () => snoozeAlert(item.medicineId, item.time));

    alertsList.appendChild(fragment);
  });
}

function renderHistory() {
  const entries = medicines.flatMap((medicine) =>
    Object.entries(medicine.takenLog || {}).flatMap(([date, times]) =>
      times.map((time) => ({
        date,
        time,
        name: medicine.name,
        dose: medicine.dose,
        caregiverMode: medicine.caregiverMode
      }))
    )
  );

  entries.sort((a, b) => {
    const dateCompare = b.date.localeCompare(a.date);
    return dateCompare || a.time.localeCompare(b.time);
  });

  const groupedEntries = entries.reduce((groups, entry) => {
    if (!groups[entry.date]) {
      groups[entry.date] = [];
    }
    groups[entry.date].push(entry);
    return groups;
  }, {});

  historyList.innerHTML = "";

  const groupedDates = Object.keys(groupedEntries);
  if (!groupedDates.length) {
    historyList.innerHTML = '<p class="empty-alert">Nenhuma dose registrada ainda.</p>';
    return;
  }

  groupedDates.forEach((date) => {
    const fragment = historyTemplate.content.cloneNode(true);
    const title = fragment.querySelector(".history-date");
    const count = fragment.querySelector(".history-count");
    const items = fragment.querySelector(".history-items");
    const formattedDate = formatHistoryDate(date);

    title.textContent = formattedDate;
    count.textContent = `${groupedEntries[date].length} dose${groupedEntries[date].length > 1 ? "s" : ""}`;

    groupedEntries[date].forEach((entry) => {
      const row = document.createElement("div");
      row.className = "history-item";
      row.innerHTML = `
        <div class="history-time">${entry.time}</div>
        <div class="history-meta">
          <strong>${entry.name}</strong>
          <span>${entry.dose}${entry.caregiverMode ? " • registrado para cuidadora" : ""}</span>
        </div>
      `;
      items.appendChild(row);
    });

    historyList.appendChild(fragment);
  });
}

function playAlarmPattern() {
  try {
    if (!audioContext) {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }

    if (audioContext.state === "suspended") {
      audioContext.resume();
    }

    const notes = [880, 740, 988, 740];
    const start = audioContext.currentTime;

    notes.forEach((frequency, index) => {
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();

      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gainNode.gain.value = 0.001;

      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);

      const noteStart = start + index * 0.35;
      gainNode.gain.exponentialRampToValueAtTime(0.24, noteStart + 0.03);
      gainNode.gain.exponentialRampToValueAtTime(0.001, noteStart + 0.32);

      oscillator.start(noteStart);
      oscillator.stop(noteStart + 0.34);
      activeOscillators.push(oscillator);
    });
  } catch {
    window.alert("Nao foi possivel tocar o alarme neste navegador.");
  }
}

function startAlarmLoop() {
  if (alarmLoopId) {
    return;
  }

  playAlarmPattern();
  alarmLoopId = window.setInterval(playAlarmPattern, 1800);
}

function stopAlarmLoop() {
  if (alarmLoopId) {
    window.clearInterval(alarmLoopId);
    alarmLoopId = null;
  }

  activeOscillators.forEach((oscillator) => {
    try {
      oscillator.stop();
    } catch {
      return;
    }
  });
  activeOscillators = [];
}

function syncAlarmLoop() {
  const hasAudibleAlert = Array.from(activeAlertKeys).some((key) => {
    const snoozedUntil = snoozedAlerts.get(key);
    return !snoozedUntil || snoozedUntil <= Date.now();
  });

  if (hasAudibleAlert) {
    startAlarmLoop();
    return;
  }

  stopAlarmLoop();
}

function snoozeAlert(medicineId, time) {
  const alertKey = `${medicineId}-${time}-${todayKey()}`;
  snoozedAlerts.set(alertKey, Date.now() + 5 * 60 * 1000);
  renderAlerts();
  syncAlarmLoop();
}

function formatHistoryDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric"
  }).format(date);
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  try {
    serviceWorkerRegistration = await navigator.serviceWorker.register("./service-worker.js");
  } catch {
    serviceWorkerRegistration = undefined;
  }
}

async function requestNotificationPermission() {
  if (!("Notification" in window)) {
    return false;
  }

  if (Notification.permission === "granted") {
    return true;
  }

  if (Notification.permission === "denied") {
    return false;
  }

  const permission = await Notification.requestPermission();
  updateNotificationButton();
  return permission === "granted";
}

function updateNotificationButton() {
  if (!enableNotificationsButton) {
    return;
  }

  if (!("Notification" in window)) {
    enableNotificationsButton.disabled = true;
    enableNotificationsButton.textContent = "Notificacoes indisponiveis";
    return;
  }

  if (Notification.permission === "granted") {
    enableNotificationsButton.disabled = true;
    enableNotificationsButton.textContent = "Notificacoes ativas";
    return;
  }

  enableNotificationsButton.disabled = false;
  enableNotificationsButton.textContent = "Ativar notificacoes";
}

async function sendBrowserNotification(medicine, time) {
  const granted = await requestNotificationPermission();
  if (!granted) {
    return;
  }

  const title = `Hora do remedio: ${medicine.name}`;
  const body = `${time} • ${medicine.dose}${medicine.caregiverMode ? " • avisar cuidadora" : ""}`;
  const options = {
    body,
    icon: "./icons/icon-192.svg",
    badge: "./icons/icon-192.svg",
    tag: `${medicine.id}-${time}-${todayKey()}`,
    renotify: true
  };

  if (serviceWorkerRegistration?.showNotification) {
    serviceWorkerRegistration.showNotification(title, options);
    return;
  }

  new Notification(title, options);
}
