import { OperationError } from '../../shared/index.ts';

// stdin of `docker login`: the username line, then the password
export const loginInput = (username: string, password: string): string => {
	if (username.includes('\n')) {
		throw new OperationError('operations.docker.multiline-login-user', {});
	}

	return `${username}\n${password}`;
};

// what `docker login` stores in `auths[registry].auth`
export const loginAuth = (username: string, password: string): string => Buffer.from(`${username}:${password}`).toString('base64');
