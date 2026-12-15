// Хранилище анкет: по одной JSON-записи на файл в data/reports.
// Запись создаётся ДО вызова модели — при сбое ответы уже сохранены,
// и повтор (retry) досчитывает ту же запись без повторного заполнения.
import { readFile, writeFile, rename, mkdir, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function createStore(dir) {
  const root = resolve(dir)
  return {
    root,
    async get(id) {
      if (!UUID.test(id)) throw new Error('BAD_ID')
      try { return JSON.parse(await readFile(join(root, id + '.json'), 'utf8')) }
      catch (e) { if (e.code === 'ENOENT') return null; throw e }
    },
    async put(entry) {
      await mkdir(root, { recursive: true })
      if (!UUID.test(entry.id)) throw new Error('BAD_ID')
      const target = join(root, entry.id + '.json')
      const temp = target + '.' + crypto.randomUUID() + '.tmp'
      // Запись через временный файл: процесс не оставит полусостояние на диске.
      await writeFile(temp, JSON.stringify(entry, null, 2) + '\n')
      await rename(temp, target)
    },
    async list() {
      await mkdir(root, { recursive: true })
      const ids = (await readdir(root)).filter(f => UUID.test(f.slice(0, -5)))
      const items = []
      for (const f of ids) {
        const entry = await this.get(f.slice(0, -5))
        if (entry) items.push(summary(entry))
      }
      return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    }
  }
}

// Краткое представление для списка разборов.
export function summary(entry) {
  return {
    id: entry.id, createdAt: entry.createdAt, status: entry.status,
    level: entry.result ? entry.result.level : null
  }
}
