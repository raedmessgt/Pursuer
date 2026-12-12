import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const revision = 'd26913e7f6af5923286eb0cf9b500ae0b17d2ac9'
const destination = fileURLToPath(new URL('../.agents/skills/', import.meta.url))
const temp = mkdtempSync(join(tmpdir(), 'pursuer-skills-'))
const source = join(temp, 'design-skills')
try {
  execFileSync('gh', ['repo', 'clone', 'youseftrk/design-skills', source, '--', '--no-checkout'], { stdio: 'inherit' })
  execFileSync('git', ['-C', source, 'restore', `--source=${revision}`, '--worktree', '--', 'skills'])
  const names = readdirSync(join(source, 'skills')).filter(name => existsSync(join(source, 'skills', name, 'SKILL.md')))
  if (names.length !== 61) throw Error('Unexpected skill count. Check the pinned revision.')
  mkdirSync(destination, { recursive: true })
  let installed = 0
  for (const name of names) {
    const from = join(source, 'skills', name)
    const target = join(destination, `pack-${name}`)
    if (existsSync(target)) continue
    const doc = readFileSync(join(from, 'SKILL.md'), 'utf8')
    // Two descriptions contain unquoted YAML colons. Keep the upstream files untouched.
    const normalized = doc.replace(/^description: (use this .*: .*)$/m, (_, value) => `description: ${JSON.stringify(value)}`)
    cpSync(from, target, { recursive: true, force: false, errorOnExist: true })
    writeFileSync(join(target, 'SKILL.md'), normalized)
    installed++
  }
  console.log(`Installed ${installed} skills; preserved ${names.length - installed} existing directories.`)
} finally {
  rmSync(temp, { recursive: true, force: true })
}
