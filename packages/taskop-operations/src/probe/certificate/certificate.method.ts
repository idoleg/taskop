import { invoke } from 'taskop-core';
import type { HostContext } from 'taskop-core';
import { opensslCertificate } from 'taskop-shell';

import { Quietly } from '../probe.steps.ts';

import type { CertificateOptions, CertificateState } from './certificate.types.ts';

// `opensslCertificate` needs openssl: without it the command would print nothing, which reads as «no TLS on the port»
export const probeCertificate = async (ctx: HostContext, options: CertificateOptions): Promise<CertificateState | undefined> =>
	invoke(ctx, opensslCertificate, options, Quietly);
