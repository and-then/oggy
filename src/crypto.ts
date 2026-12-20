const encoder = new TextEncoder();

const toHex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (str: string) => Uint8Array.from(atob(str), (ch) => ch.charCodeAt(0));

export async function sha256Hex(input: string): Promise<string> {
	return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(input)));
}

/** Compares two strings in constant time. Hashing first makes the inputs equal-length. */
export async function safeEqual(a: string, b: string): Promise<boolean> {
	const [ha, hb] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', encoder.encode(s))));
	return crypto.subtle.timingSafeEqual(ha, hb);
}

export function randomHex(bytes: number): string {
	return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** A ULID: 48-bit millisecond timestamp plus 80 random bits, Crockford base32. Sorts by creation time. */
export function ulid(): string {
	const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
	let time = Date.now();
	let id = '';
	for (let i = 0; i < 10; i++, time = Math.floor(time / 32)) id = alphabet[time % 32] + id;
	for (const byte of crypto.getRandomValues(new Uint8Array(16))) id += alphabet[byte % 32];
	return id;
}

const aesKey = (keyBase64: string) => crypto.subtle.importKey('raw', fromBase64(keyBase64), 'AES-GCM', false, ['encrypt', 'decrypt']);

/** AES-GCM encrypts `plaintext`, returning base64(iv || ciphertext). */
export async function encrypt(plaintext: string, keyBase64: string): Promise<string> {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(keyBase64), encoder.encode(plaintext)));
	return toBase64(new Uint8Array([...iv, ...ciphertext]));
}

export async function decrypt(encrypted: string, keyBase64: string): Promise<string> {
	const bytes = fromBase64(encrypted);
	const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await aesKey(keyBase64), bytes.slice(12));
	return new TextDecoder().decode(plaintext);
}
