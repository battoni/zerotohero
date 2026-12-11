// @vitest-environment node
// The shared-link choice screen (docs/spec-join.md; migration 20261211000300_join_requests.sql).
// Asking to collaborate (friend and non-friend), dedupe, withdraw, caps, the spam limits,
// the owner's decision (membership and friendship, silent decline), the remembered choice,
// join_options for each role, and AI tokens that may read but never write.
import { beforeAll, describe, expect, it } from 'vitest'
import { asAiClient, asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let ana: string, rafa: string, bruno: string, carla: string, dora: string
let pub: string, friendsOnly: string, priv: string

const NEW_TABLES = ['join_requests', 'join_choices'] as const

async function befriend(a: string, b: string, status = 'accepted') {
  await db.query(`insert into public.friendships (requester_id, addressee_id, status, responded_at) values ($1, $2, $3, $4)`, [a, b, status, status === 'accepted' ? new Date().toISOString() : null])
}

async function create(user: string, title: string, visibility = 'private') {
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [JSON.stringify({
    title, visibility, phases: [{ title: 'Base', milestones: [{ title: 'One' }] }],
  })]))
  return r[0]!.id
}

const as = <T>(user: string | null, fn: (tx: Db) => Promise<T>) => asUser(db, user, fn)
const asAi = <T>(user: string, fn: (tx: Db) => Promise<T>) => asAiClient(db, user, 'claude-ai', fn)
const q = (user: string | null, sql: string, params: unknown[] = []) => as(user, tx => rows(tx, sql, params))

const ask = (user: string | null, track: string) => q(user, 'select public.ask_to_join($1)', [track])
const withdraw = (user: string, track: string) => q(user, 'select public.withdraw_join_request($1)', [track])
const decide = (owner: string, track: string, user: string, accept: boolean) => q(owner, 'select public.decide_join_request($1, $2, $3)', [track, user, accept])
const choose = (user: string, track: string, choice: string) => q(user, 'select public.set_join_choice($1, $2)', [track, choice])
const options = (user: string | null, track: string) => q(user, 'select * from public.join_options($1)', [track])
const badges = (user: string) => q(user, 'select * from public.collab_badges()')
const requestRow = async (track: string, user: string) =>
  (await rows<{ status: string, withdrawn_at: string | null, decided_at: string | null }>(db,
    'select status, withdrawn_at, decided_at from public.join_requests where track_id = $1 and user_id = $2', [track, user]))[0]
const areFriends = async (a: string, b: string) =>
  (await rows<{ ok: boolean }>(db, `select exists (select 1 from public.friendships where status = 'accepted' and ((requester_id = $1 and addressee_id = $2) or (requester_id = $2 and addressee_id = $1))) as ok`, [a, b]))[0]!.ok
const membership = (track: string, user: string) =>
  rows(db, 'select status, invited_by from public.track_collaborators where track_id = $1 and user_id = $2', [track, user])

beforeAll(async () => {
  db = await createDb()
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
  bruno = await createUser(db, 'bruno')
  carla = await createUser(db, 'carla')
  dora = await createUser(db, 'dora')
  // ana is friends with rafa; bruno asked ana for friendship (pending); carla and dora are strangers.
  await befriend(ana, rafa)
  await befriend(bruno, ana, 'pending')
  pub = await create(ana, 'Public trail', 'public')
  friendsOnly = await create(ana, 'Friends trail', 'friends')
  priv = await create(ana, 'Private trail', 'private')
}, 60_000)

describe('asking to collaborate', () => {
  it('a friend asks on a friends-only trail; a non-friend cannot see it, so cannot ask', async () => {
    await ask(rafa, friendsOnly)
    expect(await requestRow(friendsOnly, rafa)).toMatchObject({ status: 'pending', withdrawn_at: null })
    await expect(ask(carla, friendsOnly)).rejects.toThrow(/trail not found/)
    await expect(ask(rafa, priv)).rejects.toThrow(/trail not found/)
  })

  it('a non-friend asks on a public trail; asking again is harmless (one row)', async () => {
    await ask(carla, pub)
    await ask(carla, pub)
    expect(await rows(db, 'select count(*)::int as n from public.join_requests where track_id = $1 and user_id = $2', [pub, carla])).toEqual([{ n: 1 }])
  })

  it('the owner, an anonymous caller and an AI token cannot ask', async () => {
    await expect(ask(ana, pub)).rejects.toThrow(/your own trail/)
    await expect(ask(null, pub)).rejects.toThrow(/permission denied/)
    await expect(asAi(dora, tx => tx.query('select public.ask_to_join($1)', [pub]))).rejects.toThrow(/AI app/)
    expect(await requestRow(pub, dora)).toBeUndefined()
  })

  it('an archived trail takes no requests', async () => {
    const old = await create(ana, 'Old public', 'public')
    await db.query('update public.tracks set archived_at = now() where id = $1', [old])
    await expect(ask(carla, old)).rejects.toThrow(/trail not found/)
  })

  it('someone with a pending invite is told so; an accepted collaborator asking is harmless', async () => {
    const t = await create(ana, 'Invite first', 'public')
    await q(ana, 'select public.invite_collaborator($1, $2)', [t, rafa])
    await expect(ask(rafa, t)).rejects.toThrow(/already invited/)
    await q(rafa, 'select public.respond_collab_invite($1, true)', [t])
    await ask(rafa, t)
    expect(await requestRow(t, rafa)).toBeUndefined()
  })
})

describe('who reads a request', () => {
  it('only the owner reads open requests; the person asking, other people and visitors read none', async () => {
    expect((await q(ana, 'select user_id from public.join_requests where track_id = $1 order by user_id', [pub])).length).toBe(1)
    expect(await q(carla, 'select * from public.join_requests')).toEqual([])
    expect(await q(rafa, 'select * from public.join_requests where track_id = $1', [pub])).toEqual([])
    await expect(q(null, 'select * from public.join_requests')).rejects.toThrow(/permission denied/)
    // An AI token reads like the person.
    expect((await asAi(ana, tx => rows(tx, 'select user_id from public.join_requests where track_id = $1', [pub]))).length).toBe(1)
  })

  it('the navigation counter of the owner counts open requests', async () => {
    expect(await badges(ana)).toEqual([{ invites: 0, suggestions: 0, requests: 2 }])
    expect(await badges(carla)).toEqual([{ invites: 0, suggestions: 0, requests: 0 }])
  })
})

describe('withdrawing', () => {
  it('the person withdraws: the owner no longer sees it; asking again reopens it', async () => {
    await withdraw(carla, pub)
    expect(await requestRow(pub, carla)).toMatchObject({ status: 'pending' })
    expect((await requestRow(pub, carla))!.withdrawn_at).not.toBeNull()
    expect(await q(ana, 'select user_id from public.join_requests where track_id = $1', [pub])).toEqual([])
    expect((await options(carla, pub))[0]).toMatchObject({ requested: false })
    // Harmless when there is nothing to withdraw.
    await withdraw(carla, pub)
    await withdraw(dora, pub)
    await ask(carla, pub)
    expect(await requestRow(pub, carla)).toMatchObject({ status: 'pending', withdrawn_at: null })
    expect((await options(carla, pub))[0]).toMatchObject({ requested: true })
  })

  it('an AI token cannot withdraw', async () => {
    await expect(asAi(carla, tx => tx.query('select public.withdraw_join_request($1)', [pub]))).rejects.toThrow(/AI app/)
    expect(await requestRow(pub, carla)).toMatchObject({ withdrawn_at: null })
  })
})

describe('the owner decides', () => {
  it('nobody accepts for someone else\'s trail, nor for a request that is not there', async () => {
    await expect(decide(rafa, pub, carla, true)).rejects.toThrow(/trail not found/)
    await expect(decide(carla, pub, carla, true)).rejects.toThrow(/trail not found/)
    await expect(decide(ana, pub, dora, true)).rejects.toThrow(/request not found/)
    await expect(decide(ana, priv, carla, true)).rejects.toThrow(/request not found/)
    expect(await membership(pub, carla)).toEqual([])
  })

  it('an AI token cannot accept or decline', async () => {
    await expect(asAi(ana, tx => tx.query('select public.decide_join_request($1, $2, true)', [pub, carla]))).rejects.toThrow(/AI app/)
    await expect(asAi(ana, tx => tx.query('select public.decide_join_request($1, $2, false)', [pub, carla]))).rejects.toThrow(/AI app/)
    expect(await requestRow(pub, carla)).toMatchObject({ status: 'pending' })
  })

  it('accepting a non-friend makes them an accepted collaborator and a friend', async () => {
    expect(await areFriends(ana, carla)).toBe(false)
    await decide(ana, pub, carla, true)
    expect(await membership(pub, carla)).toEqual([{ status: 'accepted', invited_by: ana }])
    expect(await areFriends(ana, carla)).toBe(true)
    expect(await requestRow(pub, carla)).toBeUndefined()
    // The collaborator rules hold from here: carla reads the trail as a member, and the
    // owner can invite her to a private trail (C1).
    expect(await q(carla, 'select public.is_track_collaborator($1) as ok', [pub])).toEqual([{ ok: true }])
    await q(ana, 'select public.invite_collaborator($1, $2)', [priv, carla])
    expect((await options(carla, pub))[0]).toMatchObject({ collaborator: true, friends: true })
  })

  it('accepting a friend makes them a member and leaves the friendship as it was', async () => {
    const before = await rows(db, 'select * from public.friendships where (requester_id = $1 and addressee_id = $2) or (requester_id = $2 and addressee_id = $1)', [ana, rafa])
    await decide(ana, friendsOnly, rafa, true)
    expect(await membership(friendsOnly, rafa)).toEqual([{ status: 'accepted', invited_by: ana }])
    expect(await rows(db, 'select * from public.friendships where (requester_id = $1 and addressee_id = $2) or (requester_id = $2 and addressee_id = $1)', [ana, rafa])).toEqual(before)
  })

  it('accepting someone with a pending friend request turns that request into a friendship', async () => {
    await ask(bruno, pub)
    await decide(ana, pub, bruno, true)
    expect(await rows(db, 'select requester_id, addressee_id, status from public.friendships where requester_id = $1 and addressee_id = $2', [bruno, ana]))
      .toEqual([{ requester_id: bruno, addressee_id: ana, status: 'accepted' }])
    expect(await rows(db, 'select count(*)::int as n from public.friendships where (requester_id = $1 and addressee_id = $2) or (requester_id = $2 and addressee_id = $1)', [ana, bruno])).toEqual([{ n: 1 }])
  })

  it('declining is silent: the person still sees "requested", cannot get past it by withdrawing, and may ask after 30 days', async () => {
    await ask(dora, pub)
    await decide(ana, pub, dora, false)
    expect(await requestRow(pub, dora)).toMatchObject({ status: 'declined' })
    expect(await membership(pub, dora)).toEqual([])
    expect(await areFriends(ana, dora)).toBe(false)
    // The owner's queue and counter drop it; dora's side looks the same as before.
    expect(await q(ana, 'select user_id from public.join_requests where track_id = $1', [pub])).toEqual([])
    expect((await options(dora, pub))[0]).toMatchObject({ requested: true })
    // Deciding again finds nothing.
    await expect(decide(ana, pub, dora, true)).rejects.toThrow(/request not found/)

    await withdraw(dora, pub)
    expect((await options(dora, pub))[0]).toMatchObject({ requested: false })
    await ask(dora, pub)
    expect(await requestRow(pub, dora)).toMatchObject({ status: 'declined', withdrawn_at: null })
    expect((await options(dora, pub))[0]).toMatchObject({ requested: true })
    expect(await q(ana, 'select user_id from public.join_requests where track_id = $1', [pub])).toEqual([])

    await db.query(`update public.join_requests set decided_at = now() - interval '31 days' where track_id = $1 and user_id = $2`, [pub, dora])
    expect((await options(dora, pub))[0]).toMatchObject({ requested: false })
    await ask(dora, pub)
    expect(await requestRow(pub, dora)).toMatchObject({ status: 'pending', decided_at: null, withdrawn_at: null })
    expect(await q(ana, 'select user_id from public.join_requests where track_id = $1', [pub])).toEqual([{ user_id: dora }])
  })

  it('accepting an invite while a request is open removes the request', async () => {
    const t = await create(ana, 'Both ways', 'public')
    await ask(rafa, t)
    await q(ana, 'select public.invite_collaborator($1, $2)', [t, rafa])
    await q(rafa, 'select public.respond_collab_invite($1, true)', [t])
    expect(await requestRow(t, rafa)).toBeUndefined()
  })

  it('accepting a request from someone already invited makes the invite accepted', async () => {
    const t = await create(ana, 'Invite then ask', 'public')
    const u = await createUser(db, 'eve')
    await ask(u, t)
    await befriend(ana, u)
    await q(ana, 'select public.invite_collaborator($1, $2)', [t, u])
    await decide(ana, t, u, true)
    expect(await membership(t, u)).toEqual([{ status: 'accepted', invited_by: ana }])
  })
})

describe('limits', () => {
  it('a full trail (20 people, invites included) takes no new request and accepts none', async () => {
    const big = await create(ana, 'Full trail', 'public')
    const late = await createUser(db, 'late')
    await ask(late, big)
    for (let i = 0; i < 20; i++) {
      const u = await createUser(db, `member${i}`)
      await befriend(ana, u)
      await q(ana, 'select public.invite_collaborator($1, $2)', [big, u])
    }
    await expect(ask(dora, big)).rejects.toThrow(/at most 20 collaborators/)
    expect((await options(dora, big))[0]).toMatchObject({ full: true })
    await expect(decide(ana, big, late, true)).rejects.toThrow(/at most 20 collaborators/)
    expect(await requestRow(big, late)).toMatchObject({ status: 'pending' })
  })

  it('at most 10 open requests per person', async () => {
    const spam = await createUser(db, 'spammer')
    const trails: string[] = []
    for (let i = 0; i < 11; i++) trails.push(await create(ana, `Open ${i}`, 'public'))
    for (let i = 0; i < 10; i++) await ask(spam, trails[i]!)
    await expect(ask(spam, trails[10]!)).rejects.toThrow(/at most 10 open requests/)
    // Withdrawing one frees a slot.
    await withdraw(spam, trails[0]!)
    await ask(spam, trails[10]!)
  })

  it('at most 20 asks per person in 24 hours, withdrawn ones included', async () => {
    const spam = await createUser(db, 'spammer2')
    const trails: string[] = []
    for (let i = 0; i < 21; i++) trails.push(await create(rafa, `Daily ${i}`, 'public'))
    for (let i = 0; i < 20; i++) {
      await ask(spam, trails[i]!)
      await withdraw(spam, trails[i]!)
    }
    await expect(ask(spam, trails[20]!)).rejects.toThrow(/too many requests to join today/)
    // Asking again where they already have a row counts once: a withdraw/ask loop on one trail
    // never shows the owner more than one request.
    await db.query(`update public.join_requests set asked_at = now() - interval '25 hours' where user_id = $1`, [spam])
    await ask(spam, trails[20]!)
  })

  // Rows written straight in: a declined-and-withdrawn row (A), a pending-and-withdrawn row (B),
  // and `others` rows on other trails, so both paths meet the same limit.
  async function declineSetup(handle: string, others: { declined?: boolean, withdrawn?: boolean }[]) {
    const u = await createUser(db, handle)
    const a = await create(rafa, `${handle} A`, 'public')
    const b = await create(rafa, `${handle} B`, 'public')
    await db.query(`insert into public.join_requests (track_id, user_id, status, decided_at, withdrawn_at) values ($1, $2, 'declined', now() - interval '1 day', now())`, [a, u])
    await db.query(`insert into public.join_requests (track_id, user_id, withdrawn_at) values ($1, $2, now())`, [b, u])
    const rest: string[] = []
    for (const [i, o] of others.entries()) {
      const t = await create(rafa, `${handle} ${i}`, 'public')
      rest.push(t)
      await db.query(
        `insert into public.join_requests (track_id, user_id, status, decided_at, withdrawn_at) values ($1, $2, $3, $4, $5)`,
        [t, u, o.declined ? 'declined' : 'pending', o.declined ? new Date(Date.now() - 86_400_000).toISOString() : null, o.withdrawn ? new Date().toISOString() : null],
      )
    }
    return { u, a, b, rest }
  }

  it('the open cap counts a declined request as open (what join_options shows), and declined or pending answer alike', async () => {
    // 9 pending and 1 declined in the last 30 days: 10 open, as join_options shows them.
    const { u, a, b, rest } = await declineSetup('capper', [...Array.from({ length: 9 }, () => ({})), { declined: true }])
    expect((await options(u, rest[9]!))[0]).toMatchObject({ requested: true })
    const fresh = await create(rafa, 'capper fresh', 'public')
    await expect(ask(u, fresh)).rejects.toThrow(/at most 10 open requests/)
    // Re-asking after withdrawing: the declined one and the pending one get the same answer.
    await expect(ask(u, a)).rejects.toThrow(/at most 10 open requests/)
    await expect(ask(u, b)).rejects.toThrow(/at most 10 open requests/)
    // One slot frees: both paths go through, and they still look the same to the person.
    await withdraw(u, rest[0]!)
    await ask(u, a)
    await withdraw(u, a)
    await ask(u, b)
    await withdraw(u, b)
    await ask(u, a)
    expect((await options(u, a))[0]).toMatchObject({ requested: true })
    expect(await requestRow(a, u)).toMatchObject({ status: 'declined', withdrawn_at: null })
    // A declined row that withdrew frees its slot like a pending one.
    await withdraw(u, rest[9]!)
    await ask(u, b)
    expect((await options(u, b))[0]).toMatchObject({ requested: true })
  })

  it('the daily cap answers a declined request like a pending one, and both renew asked_at', async () => {
    // 20 asks on other trails today (withdrawn, so the open cap stays out of the way).
    const { u, a, b, rest } = await declineSetup('daily', Array.from({ length: 20 }, () => ({ withdrawn: true })))
    await expect(ask(u, a)).rejects.toThrow(/too many requests to join today/)
    await expect(ask(u, b)).rejects.toThrow(/too many requests to join today/)
    await db.query(`update public.join_requests set asked_at = now() - interval '25 hours' where user_id = $1 and track_id = any($2)`, [u, rest])
    await db.query(`update public.join_requests set asked_at = now() - interval '25 hours' where user_id = $1 and track_id = any($2)`, [u, [a, b]])
    await ask(u, a)
    await ask(u, b)
    const fresh = await rows<{ n: number }>(db, `select count(*)::int as n from public.join_requests where user_id = $1 and asked_at > now() - interval '1 minute'`, [u])
    expect(fresh).toEqual([{ n: 2 }])
    expect(await requestRow(a, u)).toMatchObject({ status: 'declined', withdrawn_at: null })
    expect(await requestRow(b, u)).toMatchObject({ status: 'pending', withdrawn_at: null })
    // Still silent: the owner sees only the pending one.
    expect(await q(rafa, 'select user_id from public.join_requests where user_id = $1', [u])).toEqual([{ user_id: u }])
  })

  it('one person\'s asks are serialized across trails before counting (advisory lock after the tracks row lock)', async () => {
    const [f] = await rows<{ prosrc: string }>(db, `select prosrc from pg_proc where proname = 'ask_to_join'`)
    const src = f!.prosrc
    const lock = src.indexOf(`pg_advisory_xact_lock(hashtext('join:' || v_me::text))`)
    expect(lock).toBeGreaterThan(src.indexOf('for update'))
    expect(lock).toBeLessThan(src.indexOf('count(*)'))
    expect(lock).toBeLessThan(src.indexOf('from public.join_requests'))
  })
})

describe('archived trails', () => {
  it('show as full, take no choice and no decision; the owner\'s queue and counter skip them until unarchived', async () => {
    const owner = await createUser(db, 'archiver')
    const asker = await createUser(db, 'asker')
    const t = await create(owner, 'To archive', 'public')
    await ask(asker, t)
    expect(await badges(owner)).toEqual([{ invites: 0, suggestions: 0, requests: 1 }])
    await db.query('update public.tracks set archived_at = now() where id = $1', [t])
    expect((await options(asker, t))[0]).toMatchObject({ full: true, requested: true })
    await expect(choose(asker, t, 'follow')).rejects.toThrow(/trail not found/)
    await expect(decide(owner, t, asker, true)).rejects.toThrow(/archived/)
    await expect(decide(owner, t, asker, false)).rejects.toThrow(/archived/)
    expect(await requestRow(t, asker)).toMatchObject({ status: 'pending' })
    expect(await badges(owner)).toEqual([{ invites: 0, suggestions: 0, requests: 0 }])
    expect(await q(owner, 'select user_id from public.join_requests where track_id = $1', [t])).toEqual([])
    await db.query('update public.tracks set archived_at = null where id = $1', [t])
    expect(await badges(owner)).toEqual([{ invites: 0, suggestions: 0, requests: 1 }])
    await decide(owner, t, asker, true)
    expect(await membership(t, asker)).toEqual([{ status: 'accepted', invited_by: owner }])
  })
})

describe('friendship and profiles on accept', () => {
  it('the owner\'s own pending friend request to the person (never answered) becomes the friendship', async () => {
    const t = await create(ana, 'Owner asked first', 'public')
    const u = await createUser(db, 'shy')
    await befriend(ana, u, 'pending')
    await ask(u, t)
    await decide(ana, t, u, true)
    expect(await rows(db, 'select requester_id, addressee_id, status from public.friendships where (requester_id = $1 and addressee_id = $2) or (requester_id = $2 and addressee_id = $1)', [ana, u]))
      .toEqual([{ requester_id: ana, addressee_id: u, status: 'accepted' }])
  })

  it('friend_status has only pending and accepted, so accepting always ends in an accepted friendship', async () => {
    expect(await rows(db, `select unnest(enum_range(null::public.friend_status))::text as s`)).toEqual([{ s: 'pending' }, { s: 'accepted' }])
  })

  it('the owner reads the profile of a non-friend asking (the queue and the counter agree)', async () => {
    const t = await create(ana, 'Who asks', 'public')
    const u = await createUser(db, 'stranger')
    await ask(u, t)
    expect(await areFriends(ana, u)).toBe(false)
    expect(await q(ana, 'select handle from public.profiles where id = $1', [u])).toEqual([{ handle: 'stranger' }])
    const open = await q(ana, `select r.user_id, p.handle from public.join_requests r join public.profiles p on p.id = r.user_id`)
    expect(open.length).toBe((await badges(ana))[0]!.requests)
    await decide(ana, t, u, false)
  })

  it('decide_join_request locks the tracks row, then the membership, then the request (respond_collab_invite\'s order)', async () => {
    const [f] = await rows<{ prosrc: string }>(db, `select prosrc from pg_proc where proname = 'decide_join_request'`)
    const src = f!.prosrc
    const tracks = src.indexOf('from public.tracks')
    const member = src.indexOf('from public.track_collaborators where track_id = p_track and user_id = p_user for update')
    const request = src.indexOf('from public.join_requests')
    const friends = src.indexOf('public.friendships')
    expect(tracks).toBeGreaterThan(-1)
    expect(member).toBeGreaterThan(tracks)
    expect(request).toBeGreaterThan(member)
    expect(friends).toBeGreaterThan(request)
  })
})

describe('the remembered choice and join_options', () => {
  it('a viewer saves a choice; changing it replaces it; only they read it', async () => {
    const t = await create(ana, 'Choices', 'public')
    await choose(dora, t, 'look')
    await choose(dora, t, 'follow')
    expect(await q(dora, 'select choice from public.join_choices where track_id = $1', [t])).toEqual([{ choice: 'follow' }])
    expect(await q(ana, 'select * from public.join_choices where track_id = $1', [t])).toEqual([])
    expect(await q(rafa, 'select * from public.join_choices where track_id = $1', [t])).toEqual([])
    await expect(q(null, 'select * from public.join_choices')).rejects.toThrow(/permission denied/)
    expect((await options(dora, t))[0]).toMatchObject({ choice: 'follow' })
  })

  it('refuses an unknown choice, the owner, a trail the person cannot see, anonymous callers and AI tokens', async () => {
    const t = await create(ana, 'Choices 2', 'public')
    await expect(choose(dora, t, 'maybe')).rejects.toThrow(/unknown choice/)
    await expect(choose(ana, t, 'look')).rejects.toThrow(/trail not found/)
    await expect(choose(dora, priv, 'look')).rejects.toThrow(/trail not found/)
    await expect(q(null, 'select public.set_join_choice($1, $2)', [t, 'look'])).rejects.toThrow(/permission denied/)
    await expect(asAi(dora, tx => tx.query('select public.set_join_choice($1, $2)', [t, 'look']))).rejects.toThrow(/AI app/)
    expect(await rows(db, 'select * from public.join_choices where track_id = $1', [t])).toEqual([])
  })

  it('join_options shows following, my copy, the invite and friendship; nothing for the owner, hidden trails or visitors', async () => {
    const t = await create(ana, 'Options', 'public')
    expect(await options(rafa, t)).toEqual([{ choice: null, following: false, copy_id: null, requested: false, invited: false, collaborator: false, friends: true, full: false }])
    expect((await options(dora, t))[0]).toMatchObject({ friends: false })
    await q(rafa, 'insert into public.track_follows (user_id, track_id) values ($1, $2)', [rafa, t])
    const copy = (await q(rafa, 'select public.copy_track($1) as id', [t]))[0] as { id: string }
    await q(ana, 'select public.invite_collaborator($1, $2)', [t, rafa])
    expect((await options(rafa, t))[0]).toMatchObject({ following: true, copy_id: copy.id, invited: true, collaborator: false })
    expect(await options(ana, t)).toEqual([])
    expect(await options(dora, priv)).toEqual([])
    await expect(options(null, t)).rejects.toThrow(/permission denied/)
    // An AI token reads like the person.
    expect((await asAi(rafa, tx => rows(tx, 'select following from public.join_options($1)', [t])))).toEqual([{ following: true }])
  })
})

describe('the AI-token guard', () => {
  it('an AI token writes neither table directly; the API roles have no write privilege at all', async () => {
    await expect(asAi(ana, tx => tx.query('delete from public.join_requests'))).rejects.toThrow(/permission denied/)
    await expect(asAi(dora, tx => tx.query(`insert into public.join_choices (user_id, track_id, choice) values ($1, $2, 'look')`, [dora, pub]))).rejects.toThrow(/permission denied/)
    await expect(q(dora, `insert into public.join_choices (user_id, track_id, choice) values ($1, $2, 'look')`, [dora, pub])).rejects.toThrow(/permission denied/)
    await expect(q(dora, `insert into public.join_requests (track_id, user_id) values ($1, $2)`, [pub, dora])).rejects.toThrow(/permission denied/)
    await expect(q(ana, `update public.join_requests set status = 'declined', decided_at = now()`)).rejects.toThrow(/permission denied/)
  })

  it('every restrictive policy on the new tables refuses a client_id', async () => {
    const r = await rows<{ tablename: string, cmd: string, qual: string | null, with_check: string | null }>(db,
      `select tablename, cmd, qual, with_check from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE' and tablename = any($1) order by 1, 2`, [[...NEW_TABLES]])
    expect(r).toHaveLength(6)
    const deny = /auth\.jwt\(\) ->> 'client_id'::text\)\) IS NULL/
    for (const table of NEW_TABLES) {
      const mine = r.filter(x => x.tablename === table)
      expect(new Set(mine.map(x => x.cmd))).toEqual(new Set(['INSERT', 'UPDATE', 'DELETE']))
      for (const p of mine) {
        if (p.cmd !== 'INSERT') expect(p.qual).toMatch(deny)
        if (p.cmd !== 'DELETE') expect(p.with_check).toMatch(deny)
      }
    }
  })

  it('the restrictive layer alone still refuses an AI token when writing is granted', async () => {
    const attempt = async (user: string, ai: boolean, sql: string, params: unknown[]) => {
      await db.exec('savepoint attempt')
      try {
        await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user])
        await db.query(`select set_config('request.jwt.claims', $1, true)`, [ai ? JSON.stringify({ sub: user, role: 'authenticated', client_id: 'claude-ai' }) : ''])
        await db.exec('set local role authenticated')
        const res = await db.query(sql, params)
        return { affected: res.affectedRows ?? 0, error: null as string | null }
      }
      catch (e) {
        return { affected: 0, error: (e as Error).message }
      }
      finally {
        await db.exec('rollback to savepoint attempt')
        await db.exec('reset role')
      }
    }
    const t = await create(ana, 'Guarded', 'public')
    await ask(dora, t)
    await choose(dora, t, 'look')
    const writes: [string, string, unknown[]][] = [
      [rafa, 'insert into public.join_requests (track_id, user_id) values ($1, $2)', [t, rafa]],
      [rafa, `insert into public.join_choices (user_id, track_id, choice) values ($1, $2, 'look')`, [rafa, t]],
      [ana, 'update public.join_requests set asked_at = asked_at where track_id = $1', [t]],
      [ana, 'delete from public.join_requests where track_id = $1', [t]],
      [dora, 'update public.join_choices set chosen_at = chosen_at where track_id = $1', [t]],
      [dora, 'delete from public.join_choices where track_id = $1', [t]],
    ]
    await db.exec('begin')
    try {
      for (const table of NEW_TABLES) {
        await db.exec(`grant insert, update, delete on public.${table} to authenticated`)
        await db.exec(`create policy "test: open" on public.${table} for all to authenticated using (true) with check (true)`)
      }
      for (const [user, sql, params] of writes) {
        const person = await attempt(user, false, sql, params)
        expect(person.error, sql).toBeNull()
        expect(person.affected, sql).toBeGreaterThan(0)
        const ai = await attempt(user, true, sql, params)
        if (ai.error) expect(ai.error, sql).toMatch(/row-level security/)
        else expect(ai.affected, sql).toBe(0)
      }
    }
    finally {
      await db.exec('rollback')
    }
    expect(await rows(db, `select count(*)::int as n from pg_policies where policyname = 'test: open'`)).toEqual([{ n: 0 }])
  })

  it('no new function turns the RPC flag on: still only the five write RPCs call set_config', async () => {
    const r = await rows<{ proname: string }>(db, `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%set_config%' order by 1`)
    expect(r.map(x => x.proname)).toEqual(['complete_milestone', 'create_track', 'reopen_milestone', 'save_course', 'update_track'])
  })

  it('deleting the trail takes its requests and choices with it', async () => {
    const t = await create(ana, 'Gone', 'public')
    await ask(dora, t)
    await choose(dora, t, 'collaborate')
    await q(ana, 'delete from public.tracks where id = $1', [t])
    expect(await rows(db, 'select * from public.join_requests where track_id = $1', [t])).toEqual([])
    expect(await rows(db, 'select * from public.join_choices where track_id = $1', [t])).toEqual([])
  })
})
