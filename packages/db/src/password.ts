// Loaded on demand: the collab server shares this package but never hashes passwords.
const argon2 = () => import('argon2').then(m => m.default)

export const hashPassword = async (password: string): Promise<string> => (await argon2()).hash(password)
export const verifyPasswordHash = async (hash: string, password: string): Promise<boolean> => (await argon2()).verify(hash, password)
