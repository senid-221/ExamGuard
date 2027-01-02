import { readFile, writeFile, copyFile, mkdir, access, constants } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const sourceDir = path.join(root, 'windows-kiosk');
const outputDir = path.join(root, 'dist', 'public', 'downloads', 'examguard-kiosk');
const installerDir = path.join(root, 'dist', 'installer');
const installerPath = path.join(sourceDir, 'Install-ExamGuard-Kiosk.ps1');
const agentPath = path.join(sourceDir, 'ExamGuard-Kiosk-Agent.ps1');
const issPath = path.join(sourceDir, 'ExamGuard-Setup.iss');
const recoveryPilotArchivePath = path.join(installerDir, 'ExamGuard-RecoveryService-Pilot.zip');

await mkdir(outputDir, { recursive: true });
await mkdir(installerDir, { recursive: true });

const [installer, agent] = await Promise.all([
  readFile(installerPath, 'utf8'),
  readFile(agentPath, 'utf8')
]);

const placeholder = '__EXAMGUARD_EMBEDDED_AGENT_BASE64__';
if (!installer.includes(placeholder)) {
  throw new Error('Kiosk installer template is missing its embedded-agent placeholder.');
}
const embedded = Buffer.from(agent, 'utf8').toString('base64');
const standaloneInstaller = installer.replaceAll(placeholder, embedded);
if (standaloneInstaller.includes(placeholder)) {
  throw new Error('Embedded kiosk agent payload was not fully substituted.');
}
const embeddedMatch = standaloneInstaller.match(/\$embeddedAgentBase64='([^']+)'/);
if (!embeddedMatch || Buffer.from(embeddedMatch[1], 'base64').toString('utf8') !== agent) {
  throw new Error('Embedded kiosk agent payload failed round-trip verification.');
}
await writeFile(path.join(outputDir, 'Install-ExamGuard-Kiosk.ps1'), standaloneInstaller, 'utf8');

// Include the original agent as a sidecar as well as embedding it. This makes
// installation resilient to execution contexts where the generated embedded
// payload is stripped or the installer script is copied independently.
await copyFile(agentPath, path.join(outputDir, 'ExamGuard-Kiosk-Agent.ps1'));

await Promise.all([
  copyFile(path.join(sourceDir, 'ExamGuard-Kiosk-Preflight.ps1'), path.join(outputDir, 'ExamGuard-Kiosk-Preflight.ps1')),
  copyFile(path.join(sourceDir, 'ExamGuard-Setup-UI.ps1'), path.join(outputDir, 'ExamGuard-Setup-UI.ps1')),
  copyFile(path.join(sourceDir, 'Uninstall-ExamGuard-Kiosk.ps1'), path.join(outputDir, 'Uninstall-ExamGuard-Kiosk.ps1')),
  copyFile(path.join(sourceDir, 'Recover-ExamGuard-Lockdown.ps1'), path.join(outputDir, 'Recover-ExamGuard-Lockdown.ps1')),
  copyFile(path.join(sourceDir, 'README.md'), path.join(outputDir, 'README.md')),
  copyFile(path.join(sourceDir, 'INSTALLATION-GUIDE.txt'), path.join(outputDir, 'INSTALLATION-GUIDE.txt')),
  copyFile(path.join(sourceDir, 'Register-RecoveryService-FirstEnrollment.ps1'), path.join(outputDir, 'Register-RecoveryService-FirstEnrollment.ps1')),
  copyFile(path.join(sourceDir, 'Install-ExamGuard-RecoveryService.ps1'), path.join(outputDir, 'Install-ExamGuard-RecoveryService.ps1')),
  copyFile(path.join(sourceDir, 'Install-RecoveryService-AfterEnrollment.ps1'), path.join(outputDir, 'Install-RecoveryService-AfterEnrollment.ps1')),
  copyFile(path.join(root, 'apps', 'web', 'public', 'logo .png'), path.join(outputDir, 'logo.png'))
]);

// Ship the edition-aware Assigned Access examples as documentation/reference
// assets only. The installer does not apply these policies.
const templateSource = path.join(sourceDir, 'templates');
const templateOutput = path.join(outputDir, 'templates');
await mkdir(templateOutput, { recursive: true });
await mkdir(path.join(templateOutput, 'assigned-access'), { recursive: true });
await Promise.all([
  copyFile(path.join(templateSource, 'README.md'), path.join(templateOutput, 'README.md')),
  copyFile(path.join(templateSource, 'profile-matrix.json'), path.join(templateOutput, 'profile-matrix.json')),
  copyFile(path.join(templateSource, 'assigned-access', 'windows10-edge-kiosk.xml'), path.join(templateOutput, 'assigned-access', 'windows10-edge-kiosk.xml')),
  copyFile(path.join(templateSource, 'assigned-access', 'windows11-edge-kiosk.xml'), path.join(templateOutput, 'assigned-access', 'windows11-edge-kiosk.xml'))
]);

// Compile only after the Recovery Service pilot archive has been published.
// The GitHub workflow assembles this archive later in its pipeline, then invokes
// ISCC explicitly. Do not attempt an early compile with an incomplete file set.
async function compileInnoSetup() {
  try {
    await access(issPath, constants.F_OK);
  } catch {
    console.log('No Inno Setup script found; skipping setup.exe compilation.');
    return;
  }

  try {
    await access(recoveryPilotArchivePath, constants.F_OK);
  } catch {
    console.log('Recovery Service pilot archive is not ready; skipping early setup.exe compilation.');
    console.log('The Windows installer workflow compiles ExamGuard_Setup.exe after publishing the pilot archive.');
    return;
  }

  const isccCandidates = [
    'iscc',
    'ISCC',
    'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe',
    'C:\\Program Files\\Inno Setup 6\\ISCC.exe'
  ];

  let isccPath = null;
  for (const candidate of isccCandidates) {
    try {
      await access(candidate, constants.F_OK);
      isccPath = candidate;
      break;
    } catch {
      // not found
    }
  }

  if (!isccPath) {
    console.log('Inno Setup compiler (ISCC) not found; skipping setup.exe compilation.');
    console.log('To build setup.exe: install Inno Setup 6, publish the Recovery Service pilot archive, then run ISCC on windows-kiosk/ExamGuard-Setup.iss.');
    return;
  }

  console.log(`Compiling setup.exe with ${isccPath}...`);
  return new Promise((resolve, reject) => {
    const child = spawn(isccPath, [issPath], {
      cwd: root,
      stdio: 'inherit'
    });
    child.on('close', async (code) => {
      if (code === 0) {
        console.log('setup.exe compiled successfully to dist/installer/');
        const setupExe = path.join(installerDir, 'ExamGuard_Setup.exe');
        const destExe = path.join(outputDir, 'ExamGuard_Setup.exe');
        try {
          await copyFile(setupExe, destExe);
          console.log('Copied setup.exe to download directory');
        } catch (error) {
          reject(new Error(`setup.exe compiled but could not be copied to the download directory: ${error instanceof Error ? error.message : String(error)}`));
          return;
        }
        resolve();
      } else {
        reject(new Error(`ISCC exited with code ${code}`));
      }
    });
    child.on('error', reject);
  });
}

compileInnoSetup().catch(err => { console.error('setup.exe compilation failed:', err); process.exitCode = 1; });

console.log('Generated the branded, self-contained ExamGuard Windows kiosk package.');
