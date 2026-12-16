import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { sounds } from '../lib/sounds'

// The quiz-game Edge Function runs the game and broadcasts the complete state after every change.
// This hook sends requests, shows the newest state, and asks the server to move on when time is up.

const ERRORS = {
  room_not_found: 'No room has that code. Check it and try again.',
  room_full: 'This room is full (max 20 players).',
  too_many_rooms: 'You have created many rooms. Try again in an hour.',
  no_players: 'At least one player must join first.',
  no_content: 'Could not load the Pokémon. Try again later.',
  not_allowed: 'You can no longer do that in this room.',
  sign_in: 'Could not sign in to the game. Wait a moment and try again.',
}
const errorText = (code) => ERRORS[code] ?? 'Could not reach the game. Check your connection and try again.'

const ROOM_GONE = ['room_not_found', 'not_allowed']
const SCREENS = { lobby: 'lobby', playing: 'game', finished: 'results' }

async function signedInUserId() {
  const { data } = await supabase.auth.getSession()
  if (data.session) return data.session.user.id
  const { data: created, error } = await supabase.auth.signInAnonymously()
  if (error) throw new Error('sign_in')
  return created.user.id
}

async function request(action, fields) {
  const { data, error } = await supabase.functions.invoke('quiz-game', { body: { action, ...fields } })
  if (error) {
    const body = await error.context?.json?.().catch(() => null)
    throw new Error(body?.error ?? 'offline')
  }
  return data
}

export function useMultiplayer() {
  const [state, setState] = useState(null) // the newest state from the server
  const [userId, setUserId] = useState(null)
  const [error, setError] = useState(null)
  const [lost, setLost] = useState(false) // the live connection dropped
  const [loading, setLoading] = useState(false)
  const [inSettings, setInSettings] = useState(false) // host chose Play Again
  const [now, setNow] = useState(0) // server time

  // Host settings, sent when the game starts
  const [gameMode, setGameMode] = useState('open') // 'open' | 'choice'
  const [generation, setGeneration] = useState('gen1') // 'gen1' | 'gen2' | 'both'
  const [questionCount, setQuestionCount] = useState(10) // 0 = all

  // Both belong to one question and are ignored when the next one starts
  const [draft, setDraft] = useState({ questionId: null, text: '' })
  const [sent, setSent] = useState({ questionId: null, result: null })

  const stateRef = useRef(null)
  const channelRef = useRef(null)
  const clockOffset = useRef(-Infinity)
  const busyRef = useRef(false)

  const serverNow = () => Date.now() + clockOffset.current

  /** Uses a state from the server unless a newer one has already arrived. */
  const receive = useCallback((next) => {
    const current = stateRef.current
    if (current?.room.id === next.room.id && next.version <= current.version) return
    // Delivery only ever makes the server seem behind, so the largest offset is the most accurate.
    clockOffset.current = Math.max(clockOffset.current, Date.parse(next.serverTime) - Date.now())
    stateRef.current = next
    setNow(serverNow())
    setState(next)
    if (next.room.status === 'playing') setInSettings(false)
  }, [])

  const reset = useCallback(() => {
    const channel = channelRef.current
    channelRef.current = null // first, so its closing is not shown as a lost connection
    if (channel) supabase.removeChannel(channel)
    setLost(false)
    stateRef.current = null
    clockOffset.current = -Infinity
    setState(null)
    setInSettings(false)
  }, [])

  /** Fetches the state, which also recovers updates missed while offline. */
  const refresh = useCallback(async () => {
    const roomId = stateRef.current?.room.id
    if (!roomId) return
    try {
      const { state: next } = await request('state', { roomId })
      if (stateRef.current?.room.id === roomId) receive(next)
    } catch (err) {
      if (stateRef.current?.room.id !== roomId || !ROOM_GONE.includes(err.message)) return
      reset()
      setError('This room no longer exists.')
    }
  }, [receive, reset])

  /** Runs one user action at a time and shows its error. */
  const run = useCallback(async (fn) => {
    if (busyRef.current) return
    busyRef.current = true
    setLoading(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(errorText(err.message))
    } finally {
      busyRef.current = false
      setLoading(false)
    }
  }, [])

  const enterRoom = useCallback(
    (action, fields) =>
      run(async () => {
        setUserId(await signedInUserId())
        const { state: first } = await request(action, fields)
        reset()
        receive(first)
        await supabase.realtime.setAuth()
        const channel = supabase
          .channel(`quiz:${first.room.id}`, { config: { private: true } })
          .on('broadcast', { event: 'state' }, ({ payload }) => {
            if (stateRef.current?.room.id === payload.room.id) receive(payload)
          })
        channelRef.current = channel
        channel.subscribe((status) => {
          if (channelRef.current !== channel) return
          setLost(status !== 'SUBSCRIBED')
          if (status === 'SUBSCRIBED') refresh() // also after a reconnection
        })
      }),
    [run, reset, receive, refresh]
  )

  /** A host action on the current room. */
  const act = useCallback(
    (action, fields) =>
      run(async () => {
        receive((await request(action, { roomId: stateRef.current.room.id, ...fields })).state)
      }),
    [run, receive]
  )

  const question = state?.question ?? null
  const isHost = !!state && state.room.hostId === userId
  const playing = state?.room.status === 'playing'

  // Countdown clock
  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => setNow(serverNow()), 250)
    return () => clearInterval(timer)
  }, [playing])

  // When time is up, ask the server to move on, and keep asking until it has. The host asks first;
  // the others wait a little, so they only step in when the host is gone.
  const deadline = question && (question.phase === 'question' ? question.closesAt : question.nextAt)
  useEffect(() => {
    if (!deadline) return
    const { index: questionIndex, phase } = question
    const delay = () => (isHost ? 50 : 1000 + Math.random() * 1000)
    const ask = async () => {
      const roomId = stateRef.current?.room.id
      if (!roomId) return
      timer = setTimeout(ask, 3000)
      try {
        const { state: next } = await request('advance', { roomId, questionIndex, phase })
        if (stateRef.current?.room.id === roomId) receive(next)
      } catch {
        // Asked again by the timer
      }
    }
    let timer = setTimeout(ask, Math.max(0, Date.parse(deadline) - serverNow()) + delay())
    return () => clearTimeout(timer)
  }, [question?.id, question?.phase, deadline, isHost, receive])

  // Phones pause the connection in the background
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && refresh()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  // Load the next image while the answer is shown
  useEffect(() => {
    if (question?.nextImageUrl) new Image().src = question.nextImageUrl
  }, [question?.nextImageUrl])

  useEffect(() => () => channelRef.current && supabase.removeChannel(channelRef.current), [])

  const submitAnswer = async (text) => {
    if (!question || sent.questionId === question.id) return
    const questionId = question.id
    setError(null)
    setSent({ questionId, result: null })
    try {
      const { state: next, result } = await request('answer', { roomId: state.room.id, questionId, text })
      sounds[result.isCorrect ? 'correct' : 'wrong']()
      setSent({ questionId, result })
      if (stateRef.current?.room.id === next.room.id) receive(next)
    } catch (err) {
      if (err.message === 'question_closed' || err.message === 'already_answered') return refresh()
      setSent({ questionId: null, result: null }) // let the player try again
      setError(errorText(err.message))
    }
  }

  const leaveRoom = () => {
    const roomId = stateRef.current?.room.id
    if (roomId) request('leave', { roomId }).catch(() => {})
    reset()
    setError(null)
  }

  const me = state?.players.find((p) => p.id === userId)
  const result = question && sent.questionId === question.id ? sent.result : null
  const isSilhouette = question?.phase === 'question' && now < Date.parse(question.revealsAt)

  let feedback = null
  if (result) feedback = result.isCorrect ? `correct${result.points}` : 'wrong'
  else if (question?.phase === 'answer') feedback = 'skipped'

  return {
    screen: !state ? 'home' : inSettings && isHost ? 'lobby' : SCREENS[state.room.status],
    error: error ?? (lost ? 'Connection lost. Trying to reconnect…' : null),
    loading,
    userId,
    isHost,
    roomCode: state?.room.code ?? '',
    players: state?.players ?? [],
    myScore: me ?? { points: 0, correct: 0, total: 0 },
    gameHistory: state?.history ?? [],
    // question. The name is known when the question has closed.
    pokemon: question && {
      id: question.id,
      image_url: question.imageUrl,
      name: question.name,
      number: question.number,
    },
    questionIndex: question?.index ?? 0,
    totalQuestions: question?.total ?? 0,
    phase: isSilhouette ? 'silhouette' : 'image',
    silhouetteCountdown: isSilhouette ? Math.ceil((Date.parse(question.revealsAt) - now) / 1000) : 0,
    firstCorrect: question?.winnerName ?? null,
    options: question?.options ?? [],
    answered: !!question && (question.phase === 'answer' || sent.questionId === question.id || !!me?.answered),
    feedback,
    answer: draft.questionId === question?.id ? draft.text : '',
    setAnswer: (text) => setDraft({ questionId: question?.id, text }),
    // settings
    gameMode: playing ? state.room.mode : gameMode,
    setGameMode,
    generation,
    setGeneration,
    questionCount,
    setQuestionCount,
    // actions
    createRoom: (name) => enterRoom('create', { name }),
    createRoomAsTV: () => enterRoom('create', { name: null }),
    joinRoom: (name, code) => enterRoom('join', { name, code }),
    startGame: () => act('start', { mode: gameMode, generation, questionCount }),
    submitAnswer,
    revealImage: () => act('reveal', { questionIndex: question.index }),
    skipQuestion: () => act('advance', { questionIndex: question.index, phase: question.phase }),
    quitGame: () => act('end'),
    playAgain: () => setInSettings(true),
    leaveRoom,
  }
}
