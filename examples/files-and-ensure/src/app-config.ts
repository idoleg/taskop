export interface AppConfigOptions {
	readonly domain: string;
	readonly port: number;
}

export const appConfig = ({ domain, port }: AppConfigOptions): string => `# managed by taskop
[server]
domain = ${domain}
port = ${port}
`;
