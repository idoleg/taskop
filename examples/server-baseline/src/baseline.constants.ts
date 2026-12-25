export const DeployUser = 'deploy';

export const SudoersPath = '/etc/sudoers.d/deploy';

export const Sudoers = `${DeployUser} ALL=(ALL) NOPASSWD:ALL\n`;

// `KbdInteractiveAuthentication` needs OpenSSH 8.7+: Debian 12+, Ubuntu 22.04+
export const SshdHardening = `# managed by taskop
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
X11Forwarding no
`;

// `Include /etc/ssh/sshd_config.d/*.conf` comes first in Debian's and Ubuntu's sshd_config, and sshd takes the first
// value of most keywords (all four here): `00-` wins over the `50-cloud-init.conf` of cloud images, which may allow passwords
export const SshdDropInPath = '/etc/ssh/sshd_config.d/00-baseline.conf';
