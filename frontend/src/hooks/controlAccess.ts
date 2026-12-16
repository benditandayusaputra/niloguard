/** Izin mengendalikan alat. Server publik meminta PIN sekali, lalu memberi token 30 hari. */
const TOKEN_KEY = 'niloguard.control';
let memoryToken = '';
let opener: (() => Promise<boolean>) | null = null;

export function controlToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? memoryToken;
  } catch {
    return memoryToken; // penyimpanan diblokir: token berlaku sampai halaman ditutup
  }
}

export function saveControlToken(token: string): void {
  memoryToken = token;
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // lihat controlToken()
  }
}

/** Dipasang oleh PinDialog. */
export function setPinOpener(fn: (() => Promise<boolean>) | null): void {
  opener = fn;
}

export function askPin(): Promise<boolean> {
  return opener ? opener() : Promise.resolve(false);
}
