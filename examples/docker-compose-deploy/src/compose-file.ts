/** The compose project of the app: one service with a healthcheck, which `up --wait` waits for. */
export const composeFile = (image: string): string => `services:
  web:
    image: ${image}
    env_file: .env
    ports:
      - "127.0.0.1:8080:8080"
    healthcheck:
      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/health"]
      interval: 5s
      timeout: 3s
      retries: 6
    restart: unless-stopped
`;
