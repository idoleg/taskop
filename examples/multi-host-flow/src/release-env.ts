export interface ReleaseEnvOptions {
	readonly appVersion: string;
	readonly appPort: number;
	readonly dbHost: string;
}

/** The environment file the app's systemd unit reads. */
export const releaseEnv = ({ appVersion, appPort, dbHost }: ReleaseEnvOptions): string => `APP_VERSION=${appVersion}
APP_PORT=${appPort}
DATABASE_HOST=${dbHost}
`;
