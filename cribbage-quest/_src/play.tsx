import { cloneElement, render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { newDeck, parseCards, shuffle, RANK, type Card } from '@game/engine/cards'
import { makeRng } from '@game/engine/rng'
import { scoreHand, type ScoreBreakdown } from '@game/engine/score'
import { cribValue } from '@game/match/cribTable'
import { gradeDiscard, type DiscardGrade } from '@game/match/coach'
import { LanternStage, PaperFoe, PaperHero, Portrait, TrailCutIn, paperMove } from '@game/ui/LanternStage'
import { PlayingCard, CardBack } from '@game/ui/PlayingCard'

type Trio = ['eric', 'nayr', 'kam']
const PARTY: Trio = ['eric', 'nayr', 'kam']
const NAMES = { eric: 'Eric', nayr: 'Nayr', kam: 'Kam' }
const LEVELS = { eric: 1, nayr: 1, kam: 1, bear: 1, happy: 1, cody: 1 }
// The game's first fight, Moss Imp Ambush: 10 + 10 + 11 = 31.
const IMPS = [
  { id: 'imp-1', name: 'Moss Imp', hp: 10 },
  { id: 'imp-2', name: 'Twig Imp', hp: 10 },
  { id: 'imp-3', name: 'Bark Imp', hp: 11 },
]
const TOTAL = 31
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const wait = (ms: number) => new Promise((r) => setTimeout(r, calm() ? Math.min(ms, 120) : ms))

/** Damage runs front to back, and overflow carries to the next imp. */
function health(hits: number) {
  return IMPS.map((imp, i) => {
    const before = IMPS.slice(0, i).reduce((n, x) => n + x.hp, 0)
    return Math.max(0, Math.min(imp.hp, imp.hp - (hits - before)))
  })
}

interface Table { hand: Card[]; cut: Card; mine: boolean }
function deal(n: number): Table {
  const rng = makeRng((Math.random() * 2 ** 32) >>> 0)
  // Everyone's first hand is the same, so there is something worth keeping. Its cut is still random.
  const opening = n === 1 ? parseCards('2S 4C 5C 5H 6D 9H') : null
  const deck = shuffle(newDeck().filter((c) => !opening?.includes(c)), rng)
  const hand = opening ?? deck.splice(0, 6)
  return { hand: [...hand].sort((a, b) => RANK[a] - RANK[b] || a - b), cut: deck[0], mine: n % 2 === 0 }
}

/** The count out loud, one combination at a time, with the running total the way players say it. */
function steps(b: ScoreBreakdown) {
  let n = 0
  const add = (name: string, points: number, cards: Card[]) => ({ label: `${name} ${(n += points)}`, cards, total: n })
  return [
    ...b.fifteens.map((c) => add('Fifteen', 2, c)),
    ...b.pairs.map((c) => add('Pair', 2, c)),
    ...b.runs.map((c) => add('Run', c.length, c)),
    ...(b.flush ? [add('Flush', b.flush.length, b.flush)] : []),
    ...(b.nobs !== null ? [add('Nobs', 1, [b.nobs])] : []),
  ]
}

const signed = (n: number) => (n < 0 ? '−' : '+') + Math.abs(n).toFixed(1)

function Coach({ grade, mine, thrown }: { grade: DiscardGrade; mine: boolean; thrown: Card[] }) {
  const best = grade.best
  const same = grade.loss < 1e-9
  // The grade reports your throw's total; the crib's share comes from the same table the coach reads.
  const side = mine ? 1 : -1
  const yourCrib = side * cribValue(thrown[0], thrown[1])
  return (
    <div className="cq-coach">
      <div className="cq-grade" data-grade={grade.grade}>
        <b>{grade.grade}</b>
        <span>{same ? 'Nothing beats that throw.' : `${grade.loss.toFixed(1)} points behind the best throw, on average.`}</span>
      </div>
      <table>
        <thead><tr><th scope="col">On average</th><th scope="col">You</th>{!same && <th scope="col">Coach</th>}</tr></thead>
        <tbody>
          <tr><th scope="row">Your hand</th><td>{signed(grade.ev - yourCrib)}</td>{!same && <td>{signed(best.handEv)}</td>}</tr>
          <tr><th scope="row">{mine ? 'Your crib' : 'Their crib'}</th><td>{signed(yourCrib)}</td>{!same && <td>{signed(side * best.crib)}</td>}</tr>
          <tr className="sum"><th scope="row">Worth</th><td>{signed(grade.ev)}</td>{!same && <td>{signed(best.ev)}</td>}</tr>
        </tbody>
      </table>
      {!same && (
        <div className="cq-pick">
          <span>The coach throws</span>
          {best.thrown.map((c) => <PlayingCard key={c} card={c} size="micro" disabled />)}
        </div>
      )}
    </div>
  )
}

function Play() {
  const [n, setN] = useState(1)
  const [table, setTable] = useState(() => deal(1))
  const [picked, setPicked] = useState<Card[]>([])
  const [phase, setPhase] = useState<'pick' | 'count' | 'done' | 'won'>('pick')
  const [shown, setShown] = useState(0)
  const [cutUp, setCutUp] = useState(false)
  const [hits, setHits] = useState(0)
  const [cutIn, setCutIn] = useState<{ actors: Trio[number][]; points: number } | null>(null)
  const [say, setSay] = useState('')
  const stage = useRef<HTMLDivElement>(null)
  const next = useRef<HTMLButtonElement>(null)

  const keep = table.hand.filter((c) => !picked.includes(c))
  const counted = phase !== 'pick'
  const result = counted ? scoreHand(keep, table.cut) : null
  const count = result ? steps(result) : []
  const grade = counted ? gradeDiscard(table.hand, picked, table.mine) : null
  const hp = health(hits)
  const lit = phase === 'count' && shown ? count[shown - 1]?.cards ?? [] : []

  useEffect(() => { if (phase === 'done' || phase === 'won') next.current?.focus({ preventScroll: true }) }, [phase])

  function tap(c: Card) {
    if (phase !== 'pick') return
    setPicked(picked.includes(c) ? picked.filter((x) => x !== c) : picked.length < 2 ? [...picked, c] : [picked[1], c])
  }

  async function toss() {
    const score = scoreHand(keep, table.cut)
    const line = steps(score)
    const points = score.points.total
    setPhase('count')
    setShown(0)
    await wait(450)
    setCutUp(true)
    await wait(500)
    for (let i = 1; i <= line.length; i++) {
      setShown(i)
      await wait(line.length > 7 ? 220 : 340)
    }
    if (points) {
      const actors = PARTY.slice(0, points >= 12 ? 3 : points >= 8 ? 2 : 1) as Trio[number][]
      if (points >= 12 && !calm()) {
        setCutIn({ actors, points })
        await wait(840)
        setCutIn(null)
      }
      const alive = IMPS.filter((_, i) => hp[i] > 0)
      const after = health(hits + points)
      const struck = alive.filter((imp) => after[IMPS.indexOf(imp)] < hp[IMPS.indexOf(imp)])
      const scene = stage.current?.querySelector<HTMLElement>('.paper-scene')
      if (scene) {
        paperMove(scene, {
          id: 'web', source: 'party', actors, element: 'fire', kind: 'hand', label: '', cribPoints: points,
          rpgDamage: points, tier: points >= 12 ? 3 : points >= 8 ? 2 : 1, style: points >= 12 ? 'trio' : 'relay',
          targetEnemyIds: struck.map((x) => x.id), timestamp: 0,
        })
      }
      await wait(260)
    }
    const total = hits + points
    setHits(total)
    setSay(points ? `${points} points. ${Math.max(0, TOTAL - total)} of ${TOTAL} left.` : 'Nineteen. That is what players call a hand worth nothing.')
    await wait(650)
    setPhase(total >= TOTAL ? 'won' : 'done')
  }

  function again(fresh: boolean) {
    const at = fresh ? 1 : n + 1
    const t = deal(at)
    if (fresh) { setHits(0) }
    setN(at); setTable(t); setPicked([]); setCutUp(false); setShown(0); setSay(''); setPhase('pick')
  }

  const enemies = IMPS.map((imp, i) => ({ ...imp, sprite: 'moss_imp', isBoss: false, defeated: hp[i] === 0 }))
  const left = Math.max(0, TOTAL - hits)
  return (
    <>
      <div className="cq-stage" ref={stage}>
        <LanternStage realm="whispering-forest" levels={LEVELS} party={PARTY} enemies={enemies as never} outcome={phase === 'won' ? 'victory' : null} />
        {cutIn && <TrailCutIn actors={cutIn.actors} title="x Team attack" points={cutIn.points} full boss={false} />}
        <div className="cq-hud">
          <span>Moss Imp Ambush</span>
          <span className="cq-hp" role="img" aria-label={`Imps: ${left} of ${TOTAL} health left`}>
            {IMPS.map((imp, i) => <i key={imp.id} style={{ flex: imp.hp }}><b style={{ width: (100 * hp[i]) / imp.hp + '%' }} /></i>)}
          </span>
          <span className="cq-left">{left}<small> / {TOTAL}</small></span>
        </div>
      </div>

      <div className="cq-table">
        <div className="cq-felt">
          <div className="cq-prompt">
            <b>{phase === 'won' ? `Cleared in ${n} ${n === 1 ? 'deal' : 'deals'}` : phase === 'pick' ? 'Throw two to the crib' : result!.points.total ? `${count[Math.max(0, shown - 1)] && shown ? count[shown - 1].total : 0} points` : cutUp ? 'Nineteen' : 'The cut'}</b>
            <span>{phase === 'won' ? 'The imps have left the forest.' : phase === 'pick' ? (table.mine ? 'It’s your crib, so what you throw counts for you.' : 'It’s their crib, so don’t throw them anything good.') : result!.points.total || !cutUp ? 'Every point is a hit on the imps.' : 'That’s what players call a hand worth nothing.'}</span>
          </div>
          <div className={'cq-hand' + (counted ? ' kept' : '')}>
            {(counted ? keep : table.hand).map((c) =>
              cloneElement(PlayingCard({ card: c, selected: picked.includes(c), scoring: lit.includes(c), onClick: counted ? undefined : () => tap(c) }), {
                key: c, 'aria-pressed': counted ? undefined : picked.includes(c), disabled: counted,
              }))}
            {counted && (
              <div className={'cq-cut' + (cutUp ? ' up' : '')}>
                {cutUp ? <PlayingCard card={table.cut} scoring={lit.includes(table.cut)} disabled /> : <CardBack size="cut" />}
                <small>Cut</small>
              </div>
            )}
          </div>
          {counted ? (
            <ol className="cq-count">{count.slice(0, shown).map((s) => <li key={s.label}>{s.label}</li>)}</ol>
          ) : null}
          <div className="cq-act">
            {phase === 'pick' && <button type="button" className="cq-btn" disabled={picked.length !== 2} onClick={toss}>{picked.length === 2 ? 'Throw them' : `Pick ${2 - picked.length}${picked.length ? ' more' : ' cards'}`}</button>}
            {phase === 'done' && <button type="button" className="cq-btn" ref={next} onClick={() => again(false)}>Deal again</button>}
            {phase === 'won' && <>
              <button type="button" className="cq-btn" ref={next} onClick={() => again(true)}>Play it again</button>
              <a className="cq-btn ghost" href="https://apps.apple.com/us/app/cribbage-quest-card-rpg/id6840858593">34 more battles in the app</a>
            </>}
          </div>
          <p className="cq-sr" aria-live="polite">{say}</p>
        </div>
        <div className="cq-side">
          {grade ? <Coach grade={grade} mine={table.mine} thrown={picked} /> : (
            <div className="cq-wait">
              <Portrait id="eric" />
              <p>{n === 1 ? 'The coach grades your throw against all fifteen you could have made.' : `Deal ${n}. ${left} to go.`}</p>
            </div>
          )}
        </div>
      </div>
    </>
  )
}

const REALMS: Record<string, { boss: string }> = {
  'whispering-forest': { boss: 'muggins_witch' }, 'sunken-coast': { boss: 'tidecaller' }, 'ember-peaks': { boss: 'magma_king' },
  frostmarch: { boss: 'frost_queen' }, 'mirage-dunes': { boss: 'sand_sphinx' }, 'clockwork-spire': { boss: 'clockmaker' },
  'sucklings-keep': { boss: 'sir_suckling' },
}

/** The realm list is plain HTML. This gives it a stage, a boss and a soundtrack. */
function realms() {
  const root = document.getElementById('realms')
  const scene = document.getElementById('realm-scene')
  const cast = document.getElementById('realm-cast')
  const button = document.getElementById('realm-music') as HTMLButtonElement | null
  if (!root || !scene || !cast || !button) return
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[data-realm]')]
  const audio = new Audio()
  audio.preload = 'none'
  audio.loop = true
  audio.volume = 0.7
  let now = 'whispering-forest'
  const title = () => tabs.find((t) => t.dataset.realm === now)!.querySelector('b')!.textContent
  const paint = () => {
    button.setAttribute('aria-pressed', String(!audio.paused))
    button.querySelector('span')!.textContent = audio.paused ? `Play the ${title()} music` : `Playing ${title()}`
  }
  const play = () => {
    audio.src = `audio/${now}.mp3`
    audio.play().catch(() => { button.querySelector('span')!.textContent = 'The music didn’t load. Tap to retry' })
  }
  const show = (id: string) => {
    now = id
    tabs.forEach((t) => t.setAttribute('aria-pressed', String(t.dataset.realm === id)))
    scene.style.backgroundImage = `url(img/${id}.webp)`
    render(
      <>
        {PARTY.map((h, i) => <div key={h} className={'r-hero r-' + i}><PaperHero id={h} /></div>)}
        <div key={id} className="r-boss"><svg className="paper-figure" viewBox="0 0 100 114" fill="#081a1b"><PaperFoe sprite={REALMS[id].boss as never} index={0} /></svg></div>
      </>, cast)
    if (!audio.paused) play()
    paint()
  }
  tabs.forEach((t) => t.addEventListener('click', () => show(t.dataset.realm!)))
  button.addEventListener('click', () => (audio.paused ? play() : audio.pause()))
  audio.addEventListener('play', paint)
  audio.addEventListener('pause', paint)
  document.addEventListener('visibilitychange', () => { if (document.hidden) audio.pause() })
  button.hidden = false
  show(now)
}

const mount = document.getElementById('play')
if (mount) { mount.textContent = ''; render(<Play />, mount) }
realms()

// Let the lanterns and heads rest when nobody is looking.
const seen = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle('paused', !e.isIntersecting)))
document.querySelectorAll('#play, #realm-scene').forEach((el) => seen.observe(el))
