import {RelayClient} from '../veto-relay-client.js';
import {bridgeSecrets, unseal} from '../../vdo.js';

const params = new URLSearchParams(location.hash.slice(1));
const topic = params.get('channel');
if (topic) {
  const {key} = await bridgeSecrets(params.get('view'));
  new RelayClient('/api/veto-relay', [topic], async box => {
    const packet = await unseal(key, box);
    if (packet?.type === 'ww-bo3') window.setMatch(packet.match);
  });
}
