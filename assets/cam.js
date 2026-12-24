import {camTarget} from '../core.js';
import {resolveCameraCode} from './camera-code.js';
const input=document.querySelector('input'), button=document.querySelector('button'), status=document.querySelector('output');
document.querySelector('form').onsubmit=async event=>{
  event.preventDefault();
  button.disabled=true;
  status.textContent='Проверяем код…';
  try {
    const link=await resolveCameraCode(input.value);
    location.replace(link);
  } catch(error) {
    status.textContent=error.message;
    button.disabled=false;
    input.select();
  }
};
if (location.hash) {
  const target = camTarget(location.hash);
  if (target) location.replace(target);
  else status.textContent = 'Ссылка повреждена. Попроси новую ссылку или введи код.';
}
