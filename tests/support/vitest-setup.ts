import type { TestProject } from 'vitest/node'
import { startStack } from './stack.ts'

export default async function setup(project: TestProject) {
  const stack = await startStack('test', 3300)
  project.provide('baseUrl', stack.baseUrl)
  project.provide('collabUrl', stack.collabUrl)
  project.provide('collabSecret', stack.collabSecret)
  project.provide('databaseUrl', stack.databaseUrl)
  return () => stack.stop()
}

declare module 'vitest' {
  interface ProvidedContext { baseUrl: string, collabUrl: string, collabSecret: string, databaseUrl: string }
}
