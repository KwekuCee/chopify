// Holds custom server-verified session tokens strictly in JS memory
// (never written to localStorage or sessionStorage).

let memoryAuthToken: string | null = null;

export function getMemoryAuthToken(): string | null {
  return memoryAuthToken;
}

export function setMemoryAuthToken(token: string | null): void {
  memoryAuthToken = token;
}
