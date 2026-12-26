import { handle as handleSkills, prepare as prepareSkills } from "../skills/operations.mjs"

export async function prepare(context) {
  return prepareSkills(context)
}

export async function handle(action, payload, ctx) {
  return handleSkills(action, payload, ctx)
}
