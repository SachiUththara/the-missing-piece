// Settings, read from environment variables (or .env) with safe defaults.
export const config = {
  port: Number(process.env.PORT) || 3000,
};