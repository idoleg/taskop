import type { CertificateAddress, CertificateExpiry } from 'taskop-shell';

// `port`, `host` ('127.0.0.1' by default) and the SNI `serverName` (`host` by default)
export type CertificateOptions = CertificateAddress;

export type CertificateState = CertificateExpiry;
