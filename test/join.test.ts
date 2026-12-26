import { describe, expect, it } from 'vitest';
import { handleJoinRoomRequest, verifyPin } from '../src/lib/joinCore';

async function hashPinForTest(pin: string): Promise<string> {
  const iterations = 100_000;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, keyMaterial, 256);
  const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
  return `pbkdf2-sha256$${iterations}$${b64(salt)}$${b64(new Uint8Array(bits))}`;
}

describe('verifyPin', () => {
  it('accepts the correct PIN and rejects others', async () => {
    const stored = await hashPinForTest('123456');
    expect(await verifyPin('123456', stored)).toBe(true);
    expect(await verifyPin('123457', stored)).toBe(false);
    expect(await verifyPin('12345', stored)).toBe(false);
  });

  it('rejects malformed stored hashes', async () => {
    expect(await verifyPin('123456', 'plaintext')).toBe(false);
    expect(await verifyPin('123456', 'pbkdf2-sha256$10$AAAA$AAAA')).toBe(false);
    // Above the Workers PBKDF2 cap: refuse, never throw.
    expect(await verifyPin('123456', 'pbkdf2-sha256$210000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=')).toBe(false);
  });
});

describe('handleJoinRoomRequest guards', () => {
  it('requires auth', async () => {
    const res = await handleJoinRoomRequest(
      new Request('http://localhost/api/join-room', { method: 'POST', body: '{}' }),
      {},
    );
    expect(res.status).toBe(401);
  });

  it('rejects non-POST', async () => {
    const res = await handleJoinRoomRequest(new Request('http://localhost/api/join-room'), {});
    expect(res.status).toBe(405);
  });
});
