import {newBridgeCode,normalizeCode,bridgeSecrets,seal,unseal} from '../vdo.js';
import {displayRelayIdentity} from '../veto-room.js';
import {signRelayPacket,verifyRelayPacket} from './veto-relay-protocol.js';
import {pushUrl} from '../core.js';

const api = '/api/veto-relay';
const options = () => ({credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
async function cameraKeys(code) {
  const [{key},publisher] = await Promise.all([
    bridgeSecrets(code),displayRelayIdentity('cc3-webcam|'+code,'dock')
  ]);
  return {key,publisher};
}
export async function issueCameraCode(player) {
  if (!player.room || !player.id || !player.password) throw Error('Нет данных камеры');
  const code = newBridgeCode();
  const {key,publisher} = await cameraKeys(code);
  const box = await seal(key,{type:'cc3-webcam',link:pushUrl(player)});
  const packet = await signRelayPacket(publisher.key,publisher.point,box);
  const response = await fetch(api,{...options(),method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(packet)});
  if (!response.ok || !(await response.json()).accepted) throw Error('Сервер недоступен');
  return code;
}
export async function resolveCameraCode(value) {
  const code = normalizeCode(value);
  if (!code) throw Error('Проверь код. Нужно 16 латинских букв и цифр.');
  const {key,publisher:{topic}} = await cameraKeys(code);
  const response = await fetch(api+'?topics='+topic,options());
  if (!response.ok) throw Error('Сервер недоступен. Попробуй ещё раз.');
  const {records,now} = await response.json();
  const record = records?.[0];
  if (!record || !await verifyRelayPacket(record.packet,topic)) throw Error('Код не найден. Проверь символы.');
  const age = now-record.receivedAt;
  if (!Number.isFinite(age) || age < -1000 || age > 15*60000) throw Error('Срок кода истёк. Попроси новый код.');
  const data = await unseal(key,record.packet.box);
  if (data?.type !== 'cc3-webcam') throw Error('Проверь код камеры.');
  const url = new URL(data.link);
  if (url.origin !== 'https://vdo.ninja' || url.username || url.password || url.pathname !== '/' ||
      !(url.searchParams.get('push') || url.searchParams.get('id')) || !(url.searchParams.get('room') || url.searchParams.get('r'))) throw Error('Неверная ссылка камеры.');
  return url.href;
}
