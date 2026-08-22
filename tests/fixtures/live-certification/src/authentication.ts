export function authenticateUser(presentedToken: string, expectedToken: string): boolean {
  return presentedToken.length > 0 && presentedToken === expectedToken;
}
