// Only the commands: the tests of the catalog go through its exports (fixtures, forbidden programs).
export { aptGetInstall, aptGetUpdate, aptGetUpgrade, aptUpdateAge, aptUpgradeSimulation, dpkgQueryInstalled } from './apt/index.ts';
export { duSize, fileContentHash, tarArchive, tarCheck } from './archive/index.ts';
export { curlDownload, curlHttpStatus } from './curl/index.ts';
export { df } from './df/index.ts';
export {
	dockerComposeConfig,
	dockerComposeConfigHashes,
	dockerComposeContainers,
	dockerComposeDryRun,
	dockerComposeExec,
	dockerComposeRestart,
	dockerComposeUp,
	dockerImageIds,
	dockerRegistryImages,
} from './docker-compose/index.ts';
export {
	dockerComposeVersion,
	dockerInfo,
	dockerInspect,
	dockerLogin,
	dockerLoginCheck,
	dockerPs,
	dockerPublishedPorts,
	dockerRun,
} from './docker/index.ts';
export { dpkgArchitecture } from './dpkg/index.ts';
export {
	directoryEnsure,
	directoryState,
	fileHashes,
	fileNotEmpty,
	fileReadable,
	fileRemove,
	fileReplace,
	filesCopy,
	filesMove,
	fileState,
	fileWrite,
	pathExists,
	pathRemove,
} from './file/index.ts';
export { findListing } from './find/index.ts';
export { findmnt } from './findmnt/index.ts';
export { hostname, hostnamectlSetHostname } from './hostname/index.ts';
export { invokingUser } from './invoking-user/index.ts';
export { ipAddresses, ipDefaultRoutes } from './ip/index.ts';
export { missingPrograms } from './missing-programs/index.ts';
export { needrestartKernel } from './needrestart/index.ts';
export { tcpConnect } from './network/index.ts';
export { nproc } from './nproc/index.ts';
export { opConnectHeartbeat, opInject, opMissingReferences, opRead, opRun, opWhoami } from './op/index.ts';
export { opensslCertificate } from './openssl/index.ts';
export { osRelease } from './os-release/index.ts';
export { procBootId, procDeviceTreeModel, procLoad, procMeminfo, procUptime } from './proc/index.ts';
export { readFile } from './read-file/index.ts';
export { rebootMark, rebootMarked, rebootRequiredFile, systemdRunReboot } from './reboot/index.ts';
export { ss } from './ss/index.ts';
export { sysctlSystem } from './sysctl/index.ts';
export { systemctl, systemctlFailed, systemctlShow, systemctlSystemRunning } from './systemctl/index.ts';
export { systemdDetectVirt } from './systemd-detect-virt/index.ts';
export { timedatectlSetNtp, timedatectlSetTimezone, timedatectlShow } from './timedatectl/index.ts';
export { ufwAllow, ufwDefault, ufwDefaults, ufwDelete, ufwEnable, ufwShowAdded, ufwStatus } from './ufw/index.ts';
export { uname } from './uname/index.ts';
export { useradd, usermod, userState } from './user/index.ts';
