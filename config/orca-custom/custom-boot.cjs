// This must precede every application import, including modules that cache homedir().
const { app, dialog, shell } = require('electron')
const { homedir, userInfo } = require('node:os')
const { join, basename, dirname } = require('node:path')
const { existsSync, readFileSync, realpathSync, lstatSync, writeFileSync } = require('node:fs')
const name = 'Orca Custom'
const scratch =
  process.env.ORCA_BACKGROUND_LAUNCH === '1' && process.env.ORCA_GENERATE_COMPILE_CACHE === '1'
const data = scratch ? app.getPath('userData') : join(app.getPath('appData'), 'orca')
if (
  !app.isPackaged ||
  process.platform !== 'darwin' ||
  process.arch !== 'arm64' ||
  app.getName() !== name ||
  basename(process.execPath) !== name ||
  (!scratch &&
    ![name, 'orca-custom'].some(
      (n) => app.getPath('userData') === join(app.getPath('appData'), n)
    )) ||
  (scratch &&
    (!basename(dirname(data)).startsWith('orca-compile-cache-') ||
      basename(data) !== 'user-data')) ||
  process.argv.includes('--orca-uninstall-remove-agent-hooks')
) {
  throw new Error('Refusing an unexpected Orca Custom launch profile')
}
const trial = process.env.ORCA_CUSTOM_TRIAL
for (const key of Object.keys(process.env)) {
  if (
    /^(ORCA_|CLAUDE_|ANTHROPIC_|DYLD_)/i.test(key) &&
    !['ORCA_BACKGROUND_LAUNCH', 'ORCA_GENERATE_COMPILE_CACHE'].includes(key)
  ) {
    delete process.env[key]
  }
}
process.env.ORCA_DISABLE_BUN_AOT_RUNTIME = '1'
function boot() {
  if (scratch) {
    const home = join(dirname(data), 'home')
    if (homedir() !== home) {
      throw new Error('Unsafe compile home')
    }
    app.setPath('home', home)
    process.env.ORCA_DISABLE_MACOS_LOGIN_SHELL = '1'
  } else {
    const home = userInfo().homedir
    if (
      homedir() !== home ||
      app.getPath('home') !== home ||
      data !== join(home, 'Library', 'Application Support', 'orca') ||
      app.commandLine.hasSwitch('use-mock-keychain') ||
      app.commandLine.hasSwitch('user-data-dir') ||
      process.env.ORCA_GENERATE_COMPILE_CACHE !== undefined
    ) {
      throw new Error('Refusing an unexpected Orca Custom home or override')
    }
    const base = join(home, 'DevTools/apps/orca-custom')
    const updates = join(base, 'updates.noindex')
    const pending = join(updates, 'active.json')
    const current = join(base, 'current/Orca Custom.app/Contents/MacOS/Orca Custom')
    if (
      process.execPath.startsWith(`${updates}/`) ||
      (existsSync(pending) && process.execPath !== current)
    ) {
      throw new Error('Launch the current Orca Custom installation, not a staged or rollback copy.')
    }
    if (process.execPath === current && existsSync(join(updates, 'restore-prepare.json'))) {
      const cleanup = require('node:child_process').spawnSync(
        '/usr/bin/python3',
        ['-IB', join(process.resourcesPath, 'orca-custom/install.py'), 'cancel-preparation'],
        { timeout: 30000 }
      )
      if (cleanup.status !== 0) {
        dialog.showErrorBox('恢复准备未完成', '请等待恢复工具退出后重试，保留所有恢复文件。')
        app.exit(1)
        return
      }
    }
    if (existsSync(pending)) {
      const record = JSON.parse(readFileSync(pending, 'utf8'))
      if (!/^[0-9a-f-]{36}$/.test(record.id) || realpathSync(pending) !== pending) {
        throw new Error('Invalid recovery record')
      }
      const id = trial
      if (!id) {
        return app.whenReady().then(() => {
          const started = ['trial', 'committed'].includes(record.phase)
          const helper = /^Orca Custom Recovery [a-f0-9]{12}\.app$/.test(record.recovery)
            ? join(updates, record.recovery)
            : undefined
          const restoring = ['restoring', 'restored'].includes(record.phase)
          const answer = dialog.showMessageBoxSync({
            type: 'warning',
            buttons: [
              restoring ? '继续恢复' : started ? '重试当前新版' : '检查并恢复启动',
              helper ? '定位恢复工具' : '查看恢复文件',
              '退出'
            ],
            cancelId: 2,
            defaultId: 2,
            message: 'Orca Custom 更新尚未完成',
            detail: restoring
              ? '请完全退出后双击 Finder 中的恢复工具，继续恢复应用和两份数据。'
              : started && helper
                ? '重试会保留当前数据。若要退回旧版，请定位恢复工具，完全退出后双击它。新版产生的工作会另存。'
                : started
                  ? '新版可能已有新工作。重试保留当前数据。若选择恢复，请完全退出，先另存当前应用、数据和更新记录。将恢复副本中的应用、data、dot-orca 分别还原到 current、~/Library/Application Support/orca、~/.orca，再移走 active.json。'
                  : '将核对切换状态。更新仍在进行时请稍候再打开。'
          })
          if (answer === 1 || (answer === 0 && restoring)) {
            shell.showItemInFolder(helper ?? join(updates, `pair-${record.id}`))
            process.exit(0)
          }
          if (answer !== 0) {
            process.exit(0)
          }
          const recovery = require('node:child_process').spawnSync(
            '/usr/bin/python3',
            ['-IB', join(process.resourcesPath, 'orca-custom/install.py'), 'recover-dialog'],
            { input: record.id, encoding: 'utf8', timeout: 120000 }
          )
          if (recovery.status !== 0) {
            dialog.showErrorBox(
              '无法恢复启动',
              '更新仍在运行，或文件校验未通过。请稍后重试，保留所有恢复文件。'
            )
            process.exit(1)
          }
          // The verified installer already requested a fresh LaunchServices instance.
          app.exit(0)
        })
      }
      if (
        record.id !== id ||
        !['trial', 'committed'].includes(record.phase) ||
        record.version !== app.getVersion()
      ) {
        throw new Error('Trial identity changed')
      }
      writeFileSync(join(updates, `${id}.trial`), String(process.pid), { flag: 'wx', mode: 0o600 })
      Object.defineProperty(process, 'orcaCustomTrial', { value: id })
    } else if (trial) {
      throw new Error('Unexpected trial launch')
    }
    if (realpathSync(data) !== data || !lstatSync(data).isDirectory()) {
      throw new Error('Unsafe Orca Custom root')
    }
    const activation = join(data, 'orca-custom-primary.json')
    const stat = lstatSync(activation)
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.uid !== process.getuid() ||
      stat.mode & 0o077 ||
      stat.size > 4096
    ) {
      throw new Error('Unsafe activation file')
    }
    const { claudeConfigDir, claudeLauncher, format } = JSON.parse(readFileSync(activation, 'utf8'))
    for (const dir of [data, claudeConfigDir]) {
      const info = lstatSync(dir)
      if (
        format !== 1 ||
        !info.isDirectory() ||
        info.uid !== process.getuid() ||
        realpathSync(dir) !== dir ||
        !dir.startsWith(`${home}/`)
      ) {
        throw new Error('Unsafe Orca Custom profile')
      }
    }
    for (const path of [join(home, '.claude'), join(home, '.config', 'claude')]) {
      let target = path
      try {
        target = realpathSync(path)
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw error
        }
      }
      if (
        `${claudeConfigDir}/`.startsWith(`${target}/`) ||
        `${target}/`.startsWith(`${claudeConfigDir}/`)
      ) {
        throw new Error('Refusing default Claude home')
      }
    }
    const launcher = lstatSync(claudeLauncher)
    if (
      !launcher.isFile() ||
      launcher.uid !== process.getuid() ||
      !(launcher.mode & 0o100) ||
      launcher.mode & 0o022 ||
      !claudeLauncher.startsWith(`${home}/`) ||
      realpathSync(claudeLauncher) !== claudeLauncher ||
      basename(claudeLauncher) === 'claude'
    ) {
      throw new Error('Unsafe dedicated Claude launcher')
    }
    Object.defineProperty(process, 'orcaCustomClaudeLauncher', { value: claudeLauncher })
    Object.defineProperty(process, 'orcaCustomClaudeWork', {
      value: Object.freeze({
        dir: join(home, '.claude-asvm-work'),
        launcher: join(home, 'DevTools/tools/claude-env-kit/hosts/work/bin/claude-work')
      })
    })
    // A main-process override only. Shells and other providers must not inherit this account.
    Object.defineProperty(process, 'orcaCustomClaudeDir', { value: claudeConfigDir })
  }
  process.env.ORCA_USER_DATA_PATH = data
  app.setPath('userData', data)
  app.setPath('sessionData', data)
  app.setName(name)
  require('./out/main/index.js')
}
boot()
