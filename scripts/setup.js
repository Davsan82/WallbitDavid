import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { hashPassword } from '../src/security.js';

let hidden = false;
const output = new Writable({
  write(chunk, _, done) { if (!hidden) process.stdout.write(chunk); done(); }
});
output.isTTY = Boolean(process.stdout.isTTY);
const rl = createInterface({ input: process.stdin, output, terminal: Boolean(process.stdin.isTTY) });
try {
  if (!process.stdin.isTTY) throw new Error('El asistente de configuración necesita una terminal interactiva.');
  const email = (await rl.question('Correo de acceso: ')).trim().toLowerCase();
  if (!/^[^\s=@]+@[^\s=@]+\.[^\s=@]+$/.test(email)) throw new Error('Ingresa un correo válido.');
  process.stdout.write('Contraseña de al menos 12 caracteres: ');
  hidden = true;
  const password = await rl.question('');
  process.stdout.write('\n');
  if (password.length < 12 || password.length > 256) throw new Error('La contraseña debe tener entre 12 y 256 caracteres.');
  const content = [
    'APP_EMAIL=' + JSON.stringify(email),
    'APP_PASSWORD_HASH=' + await hashPassword(password),
    'APP_SECRET=' + randomBytes(32).toString('hex'),
    'HOST=127.0.0.1',
    'PORT=3000',
    ''
  ].join('\n');
  await writeFile('.env', content, { flag: 'wx', mode: 0o600 });
  console.log('Configuración guardada en .env. Ejecuta npm start.');
} catch (error) {
  console.error(error.code === 'EEXIST' ? 'Ya existe .env. Conserva ese archivo para mantener acceso a los datos cifrados.' : error.message);
  process.exitCode = 1;
} finally {
  rl.close();
}
