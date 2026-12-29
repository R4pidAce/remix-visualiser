import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeInbox, lanAddresses, openInbox, takeSong } from '../phone.js';

test('a song sent with the right key reaches the app once', async (t) => {
  t.after(closeInbox);
  const { url, token } = await openInbox({ port: 8390, host: '127.0.0.1' });
  const base = url.split('/?')[0];
  assert.equal((await fetch(`${base}/?k=wrong`)).status, 403);
  assert.equal((await fetch(`${base}/upload?k=wrong`, { method: 'POST', body: 'x' })).status, 403);
  assert.match(await (await fetch(url)).text(), /Choose a song/);
  assert.equal(await takeSong(token, 10), null);

  const waiting = takeSong(token);
  const sent = await fetch(`${base}/upload?k=${token}&name=${encodeURIComponent('My Song ♫.mp3')}`, { method: 'POST', body: 'abc' });
  assert.equal(sent.status, 200);
  const song = await waiting;
  assert.equal(song.name, 'My Song ♫.mp3');
  assert.equal(song.data.toString(), 'abc');
  // The upload page closes as soon as the song has been handed over.
  assert.equal(await takeSong(token), undefined);
});

test('prefers the Wi-Fi or Ethernet address over virtual adapters', () => {
  const v4 = (address) => [{ family: 'IPv4', address, internal: false }];
  assert.deepEqual(
    lanAddresses({ 'vEthernet (WSL)': v4('172.20.0.1'), 'Wi-Fi': v4('192.168.1.20') }),
    ['192.168.1.20', '172.20.0.1'],
  );
});
