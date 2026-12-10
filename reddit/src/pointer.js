const ov = $('ov');
let uiOpen = 0, uc = 0;
$('start').onclick = () => { ov.style.display = 'none'; };
const worldCanvas = ren.domElement;
let drag = null;
worldCanvas.addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'touch' || ![0, 2].includes(event.button) || uiOpen || ov.style.display !== 'none') return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0, moved: false, button: event.button };
  worldCanvas.setPointerCapture(event.pointerId);
});
worldCanvas.addEventListener('pointermove', (event) => {
  if (drag?.id !== event.pointerId) return;
  drag.dx += event.clientX - drag.x;
  drag.dy += event.clientY - drag.y;
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (!drag.moved && Math.hypot(drag.dx, drag.dy) < 5) return;
  drag.moved = true;
  P.yaw -= drag.dx * .006;
  P.pitch = Math.max(-1.55, Math.min(1.55, P.pitch - drag.dy * .006));
  drag.dx = drag.dy = 0;
});
worldCanvas.addEventListener('pointerup', (event) => {
  if (drag?.id !== event.pointerId) return;
  const { moved, button } = drag;
  drag = null;
  if (!moved) worldCanvas.dispatchEvent(new MouseEvent('wbc-world-click', { button }));
});
worldCanvas.addEventListener('lostpointercapture', () => { drag = null; });
addEventListener('blur', () => { for (const code of Object.keys(key)) key[code] = 0; });
