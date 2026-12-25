'use strict';
const button = document.getElementById('allow');
button.onclick = async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(t => t.stop());
    button.textContent = 'Listo';
    setTimeout(() => window.close(), 700);
  } catch {
    button.textContent = 'Micrófono bloqueado';
  }
};
