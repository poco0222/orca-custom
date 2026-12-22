import { describe, expect, it } from 'vitest'
import {
  formatAutomationEventTrigger,
  offeredEvents,
  parseAutomationEventTrigger
} from './automation-event-trigger-spec'
import { formatAutomationTriggerOptions } from './automation-trigger-options'

const WORKFLOW_RUN = 'https://github.com/acme/widgets/actions/runs/9000000001'

describe('--on trigger specs', () => {
  it('reads an event with its filters', () => {
    expect(
      parseAutomationEventTrigger(
        'github.mentioned in=C2,C1 contains="deploy \\"now\\"" subject=T:C:1'
      )
    ).toMatchObject({
      source: 'github',
      event: 'mentioned',
      in: ['C1', 'C2'],
      textContains: 'deploy "now"',
      subject: 'T:C:1'
    })
  })

  it('rejects unfinished or unseparated quoted filters instead of saving a different rule', () => {
    expect(() => parseAutomationEventTrigger('github.ci_failed contains="deploy')).toThrow(
      'needs a closing double quote'
    )
    expect(() =>
      parseAutomationEventTrigger('github.ci_failed subject="deploy"label=INBOX')
    ).toThrow('needs whitespace between filters')
  })

  it('formats a trigger back to the spec it was read from', () => {
    const trigger = parseAutomationEventTrigger('github.comment subject=T:C:1 contains="a b"')
    expect(formatAutomationEventTrigger(trigger)).toBe(
      'github.comment contains="a b" subject=T:C:1'
    )
    expect(parseAutomationEventTrigger(formatAutomationEventTrigger(trigger))).toEqual(trigger)
    const spaced = parseAutomationEventTrigger('github.issue_opened in="Core Platform,Mobile Apps"')
    expect(formatAutomationEventTrigger(spaced)).toBe(
      'github.issue_opened in="Core Platform,Mobile Apps"'
    )
    expect(parseAutomationEventTrigger(formatAutomationEventTrigger(spaced))).toEqual(spaced)
  })

  it.each(['gmail.new_email', 'calendar.starting_soon'])(
    'refuses a retired %s trigger',
    (event) => {
      expect(() => parseAutomationEventTrigger(event)).toThrow('Unknown event')
    }
  )

  it('parses and formats webhook filters for a new hook', () => {
    const trigger = parseAutomationEventTrigger(
      'webhook.call where="body.action in opened, reopened" where="headers.X-GitHub-Event = pull_request" where="body.draft !exists" contains="deploy now" pick=body.number,body.title subject-from=body.number subject=4512'
    )
    expect(trigger).toEqual({
      id: '',
      source: 'webhook',
      event: 'call',
      rev: 0,
      where: [
        { path: 'body.action', op: 'in', values: ['opened', 'reopened'] },
        { path: 'headers.X-GitHub-Event', op: '=', values: ['pull_request'] },
        { path: 'body.draft', op: '!exists' }
      ],
      textContains: 'deploy now',
      pick: ['body.number', 'body.title'],
      subjectFrom: 'body.number',
      subject: '4512'
    })
    expect(formatAutomationEventTrigger(trigger)).toBe(
      'webhook.call where="body.action in opened,reopened" where="headers.X-GitHub-Event = pull_request" where="body.draft !exists" contains="deploy now" pick=body.number,body.title subject-from=body.number subject=4512'
    )
    // One value may hold commas; only `in` lists.
    expect(
      parseAutomationEventTrigger('webhook.call where="body.title contains a, b"')
    ).toMatchObject({
      where: [{ path: 'body.title', op: 'contains', values: ['a, b'] }]
    })
  })

  it('keeps one id for the same rule however it is written', () => {
    const a = parseAutomationEventTrigger('github.comment in=C1,C2')
    const b = parseAutomationEventTrigger('  github.comment   in=C2,C1,C2 ')
    expect(a.id).toMatch(/^on-[0-9a-f]{16}$/)
    expect(b.id).toBe(a.id)
    expect(parseAutomationEventTrigger('github.comment in=C1').id).not.toBe(a.id)
  })

  it.each([
    ['', '--on needs an event'],
    ['slack.message', 'Unknown event'],
    ['linear.assigned', 'Unknown event'],
    ['github.comment in=C1,', 'needs in= to list places'],
    ['github.mentioned.extra', 'Unknown event'],
    ['github.comment on=mine', 'Unknown filter'],
    ['github.comment project=ENG', 'Unknown filter'],
    ['github.mentioned from=,', 'needs from= to list people'],
    ['github.mentioned who=me', 'Unknown filter "who=me"'],
    ['github.mentioned deploy', 'Unknown filter "deploy"'],
    ['github.mentioned in=C1 in=C2', 'needs one value for in='],
    ['github.mentioned contains=', 'needs one value for contains='],
    ['github.comment subject="   "', 'needs one value for subject='],
    ['webhook.call in=C0123', 'Unknown filter "in="'],
    ['webhook.call where="body.action ~ x"', 'where= takes "<path> <op> <value>"'],
    ['webhook.call where="body.draft exists false"', 'where="body.draft exists" takes no value'],
    ['webhook.call where="body.draft !exists true"', 'where="body.draft !exists" takes no value'],
    ['webhook.call pick=a pick=b', 'needs one value for pick=']
  ])('refuses %j', (spec, message) => {
    expect(() => parseAutomationEventTrigger(spec)).toThrow(message)
  })

  it('keeps a name, link or ref as written, for the host to look up; an id or key in its one spelling', () => {
    expect(
      parseAutomationEventTrigger('github.pr_opened in=Acme/Web subject=Acme/Web#8')
    ).toMatchObject({
      in: ['acme/web'],
      subject: 'acme/web#8'
    })
  })

  it('takes except= people beside from=, round-trips, and keeps the id of a rule without it', () => {
    const plain = parseAutomationEventTrigger('github.comment in=acme/web from=@sam')
    const narrowed = parseAutomationEventTrigger(
      'github.comment in=acme/web from=@sam except=@release-service,@ci'
    )
    expect(narrowed).toMatchObject({ from: ['@sam'], exceptFrom: ['@ci', '@release-service'] })
    expect(narrowed.id).not.toBe(plain.id)
    expect(parseAutomationEventTrigger(formatAutomationEventTrigger(narrowed))).toEqual(narrowed)
    // Hardcoded pre-except= digest so rules saved before except= stay byte-identical.
    expect(plain.id).toBe('on-f84891a340bcdeb1')
    expect(plain).not.toHaveProperty('exceptFrom')
    const spaced = parseAutomationEventTrigger('github.comment except="Release Service"')
    expect(formatAutomationEventTrigger(spaced)).toBe('github.comment except="Release Service"')
    expect(parseAutomationEventTrigger(formatAutomationEventTrigger(spaced))).toEqual(spaced)
    expect(() => parseAutomationEventTrigger('github.assigned except=@ci,')).toThrow(
      'needs except= to list people'
    )
    expect(() => parseAutomationEventTrigger('github.assigned except=me')).toThrow('not me')
  })

  it('reads a GitHub rule on one pull request', () => {
    expect(parseAutomationEventTrigger('github.ci_failed subject=acme/web#482')).toMatchObject({
      source: 'github',
      event: 'ci_failed',
      subject: 'acme/web#482'
    })
    // One spelling of a GitHub name, so its rule keeps one id.
    const mixed = parseAutomationEventTrigger('github.pr_opened in=Acme/Web subject=Acme/Web#1')
    expect(mixed).toEqual(
      parseAutomationEventTrigger('github.pr_opened in=acme/web subject=acme/web#1')
    )
    expect(mixed).toMatchObject({ in: ['acme/web'], subject: 'acme/web#1' })
  })

  it('normalizes a GitHub run link and round-trips the workflow filter', () => {
    const parse = (spec: string) => parseAutomationEventTrigger(`github.workflow_finished ${spec}`)
    const rule = parse(`run=${WORKFLOW_RUN} contains="[conclusion=failure]"`)
    expect(rule).toMatchObject({
      source: 'github',
      event: 'workflow_finished',
      in: ['acme/widgets'],
      run: '9000000001'
    })
    // A job's link and the run page's Usage tab name the run too.
    for (const suffix of ['/job/132625440486', '/usage', '/usage/', '/', '?pr=8']) {
      expect(parse(`in=Acme/Widgets run=${WORKFLOW_RUN}${suffix}`)).toMatchObject({
        in: ['acme/widgets'],
        run: '9000000001'
      })
    }
    const spec = formatAutomationEventTrigger(rule)
    expect(spec).toBe(
      'github.workflow_finished in=acme/widgets contains=[conclusion=failure] run=9000000001'
    )
    expect(parseAutomationEventTrigger(spec)).toEqual(rule)
    expect(parseAutomationEventTrigger(spec.replace('9000000001', '9000000002')).id).not.toBe(
      rule.id
    )
  })

  it('rejects ambiguous, unrelated or misplaced GitHub workflow run filters', () => {
    const parse = (spec: string) => parseAutomationEventTrigger(`github.workflow_finished ${spec}`)
    for (const link of [
      `${WORKFLOW_RUN}/attempts/2`,
      `${WORKFLOW_RUN}/attempts/2/job/132625440486`
    ]) {
      expect(() => parse(`run=${link}`)).toThrow('without /attempts/')
    }
    for (const run of [
      'https://github.com/acme/widgets/pull/8',
      'https://example.com/a/b/actions/runs/1',
      `${WORKFLOW_RUN}x`,
      'latest'
    ]) {
      expect(() => parse(`run=${run}`)).toThrow("run= takes the run's link")
    }
    expect(() => parseAutomationEventTrigger(`github.ci_failed run=${WORKFLOW_RUN}`)).toThrow(
      'run= is for github.workflow_finished only'
    )
    expect(() => parse(`in=acme/infra run=${WORKFLOW_RUN}`)).toThrow('the run is in acme/widgets')
    expect(() => parse('run=42')).toThrow('run=<id> needs in=')
  })

  it('reads label= on github.labeled only, keeping the id of a rule without it', () => {
    const bug = parseAutomationEventTrigger('github.labeled in=acme/web label="Needs review"')
    expect(bug).toMatchObject({ event: 'labeled', label: 'Needs review' })
    expect(formatAutomationEventTrigger(bug)).toBe(
      'github.labeled in=acme/web label="Needs review"'
    )
    expect(parseAutomationEventTrigger(formatAutomationEventTrigger(bug))).toEqual(bug)
    // Its case doesn't make another rule.
    expect(parseAutomationEventTrigger('github.labeled in=acme/web label="needs REVIEW"').id).toBe(
      bug.id
    )
    expect(parseAutomationEventTrigger('github.labeled in=acme/web').id).not.toBe(bug.id)
    expect(() => parseAutomationEventTrigger('github.comment label=bug')).toThrow(
      'label= is for github.labeled only'
    )
    // Blank once trimmed: refused, never saved as a rule on every label.
    expect(() => parseAutomationEventTrigger('github.labeled in=acme/web label="   "')).toThrow(
      'needs label= to name a label'
    )
  })

  it('reads from=me as your own pull requests, on github.pr_opened only', () => {
    const mine = parseAutomationEventTrigger('github.pr_opened in=acme/web from=me')
    expect(mine).toMatchObject({ source: 'github', event: 'pr_opened', fromOwner: true })
    expect(mine).not.toHaveProperty('from')
    expect(formatAutomationEventTrigger(mine)).toBe('github.pr_opened in=acme/web from=me')
    expect(parseAutomationEventTrigger(formatAutomationEventTrigger(mine))).toEqual(mine)
    // Beside other people, and however me is written.
    const withDana = parseAutomationEventTrigger('github.pr_opened from=@dana,@Me')
    expect(withDana).toMatchObject({ from: ['@dana'], fromOwner: true })
    expect(formatAutomationEventTrigger(withDana)).toBe('github.pr_opened from=me,@dana')
    // Its own id, and the rules without it keep theirs.
    const anyone = parseAutomationEventTrigger('github.pr_opened in=acme/web')
    expect(mine.id).not.toBe(anyone.id)
    expect(parseAutomationEventTrigger('github.pr_opened from=@dana').id).not.toBe(withDana.id)
    for (const spec of ['github.comment from=me', 'github.pr_pushed from=me']) {
      expect(() => parseAutomationEventTrigger(spec)).toThrow(
        'from=me is for github.pr_opened only'
      )
    }
  })

  it("offers newer GitHub events and webhooks according to the bot's cloud capabilities", () => {
    const bot = { name: 'Scout', github: {} }
    const older = formatAutomationTriggerOptions('github', bot)
    expect(older).not.toContain('github.ci_passed  when')
    expect(older).not.toContain('label=<name>')
    expect(older).toContain('github.ci_failed  when')
    expect(older).toContain("Scout's Orca Cloud doesn't send github.ci_passed")
    expect(offeredEvents('github', bot)).not.toContain('ci_passed')
    expect(offeredEvents('github', bot)).toContain('ci_failed')
    const newer = { ...bot, githubEvents2: true }
    expect(formatAutomationTriggerOptions('github', newer)).toContain('github.ci_passed  when')
    expect(formatAutomationTriggerOptions('github', newer)).toContain('label=<name>')
    expect(formatAutomationTriggerOptions('github', newer)).not.toContain("doesn't send")
    expect(offeredEvents('github', newer)).toContain('security_alert')
    expect(formatAutomationTriggerOptions(undefined, { name: 'Scout' })).not.toContain(
      'webhook.call'
    )
    expect(formatAutomationTriggerOptions(undefined, { name: 'Scout', webhooks: true })).toContain(
      'webhook.call'
    )
  })

  it('says which host is not signed in to Orca Cloud, and on a headless server how it signs in', () => {
    const desktop = formatAutomationTriggerOptions(undefined, {
      name: 'Scout',
      cloudSignedOut: true,
      signInServer: null
    })
    expect(desktop).toContain("This computer isn't signed in to Orca Cloud")
    expect(desktop).not.toContain('orca auth login')
    // An older host doesn't say whether it has a window: its terminal sign-in stays in view.
    const older = formatAutomationTriggerOptions(undefined, { name: 'Scout', cloudSignedOut: true })
    expect(older).toContain("This computer isn't signed in to Orca Cloud")
    expect(older).toContain('On a server with no Orca window, `orca auth login` on it signs it in.')
    const server = formatAutomationTriggerOptions(undefined, {
      name: 'Scout',
      cloudSignedOut: true,
      signInServer: 'box1'
    })
    expect(server).toContain("This Orca server (box1) isn't signed in to Orca Cloud")
    expect(server).toContain('`orca auth login` in a terminal on box1')
  })
})
