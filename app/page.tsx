'use client'

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { callAIAgent, type AIAgentResponse } from '@/lib/aiAgent'
import { uploadAndTrainDocument, getDocuments, deleteDocuments, type RAGDocument } from '@/lib/ragKnowledgeBase'
import { useLyzrAgentEvents } from '@/lib/lyzrAgentEvents'
import { AgentActivityPanel } from '@/components/AgentActivityPanel'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { FiSend, FiPlus, FiMenu, FiX, FiSearch, FiUpload, FiTrash2, FiMessageSquare, FiChevronRight, FiFile, FiPackage } from 'react-icons/fi'

// ─── Constants ─────────────────────────────────────────────────────────────────
const AGENT_ID = '6994c1dbf494b62499364b4d'
const RAG_ID = '6994c1c67049059138dd23f5'

// ─── Types ─────────────────────────────────────────────────────────────────────
interface Recommendation {
  product_name: string
  description: string
  fit_reason: string
}

interface AgentParsedResult {
  response: string
  recommendations: Recommendation[]
  has_recommendations: boolean
}

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  recommendations: Recommendation[]
  has_recommendations: boolean
  timestamp: string
  error?: boolean
}

interface Conversation {
  id: string
  title: string
  messages: ChatMessage[]
  sessionId: string
  createdAt: string
  updatedAt: string
}

// ─── Sample data ───────────────────────────────────────────────────────────────
const SAMPLE_CONVERSATIONS: Conversation[] = [
  {
    id: 'sample-1',
    title: 'Looking for running shoes',
    sessionId: 'sample-session-1',
    createdAt: '2026-02-16T10:00:00Z',
    updatedAt: '2026-02-16T10:01:00Z',
    messages: [
      {
        id: 's1-m1',
        role: 'user',
        content: 'I need a pair of running shoes for marathon training. I tend to overpronate and prefer a cushioned ride.',
        recommendations: [],
        has_recommendations: false,
        timestamp: '2026-02-16T10:00:00Z',
      },
      {
        id: 's1-m2',
        role: 'assistant',
        content: 'Based on your marathon training needs and overpronation, here are my top recommendations. Each of these offers stability features with premium cushioning for those long training runs.',
        recommendations: [
          { product_name: 'ASICS Gel-Kayano 30', description: 'Premium stability running shoe with FF BLAST PLUS cushioning and 4D guidance system for overpronation support.', fit_reason: 'Excellent overpronation control with superior cushioning for marathon distances.' },
          { product_name: 'Brooks Adrenaline GTS 23', description: 'GuideRails support system with DNA LOFT cushioning providing a smooth, balanced ride.', fit_reason: 'Reliable stability shoe trusted by marathon runners, great for high mileage.' },
          { product_name: 'New Balance Fresh Foam X 860v13', description: 'Fresh Foam X midsole with medial post for stability, featuring a breathable engineered mesh upper.', fit_reason: 'Perfect balance of cushioning and stability at a competitive price point.' },
        ],
        has_recommendations: true,
        timestamp: '2026-02-16T10:00:05Z',
      },
    ],
  },
  {
    id: 'sample-2',
    title: 'Office desk setup advice',
    sessionId: 'sample-session-2',
    createdAt: '2026-02-15T14:00:00Z',
    updatedAt: '2026-02-15T14:01:00Z',
    messages: [
      {
        id: 's2-m1',
        role: 'user',
        content: 'I work from home 8+ hours a day and need a good ergonomic chair and standing desk.',
        recommendations: [],
        has_recommendations: false,
        timestamp: '2026-02-15T14:00:00Z',
      },
      {
        id: 's2-m2',
        role: 'assistant',
        content: 'Great choice investing in your workspace ergonomics! For long work sessions, here are my top picks that balance comfort, adjustability, and durability.',
        recommendations: [
          { product_name: 'Herman Miller Aeron', description: 'Iconic ergonomic office chair with PostureFit SL spinal support and 8Z Pellicle suspension.', fit_reason: 'Industry-leading ergonomics for all-day sitting with 12-year warranty.' },
          { product_name: 'Uplift V2 Standing Desk', description: 'Commercial-grade electric standing desk with advanced keypad, 355 lb capacity, and rapid height adjustment.', fit_reason: 'Smooth, quiet transitions between sitting and standing throughout your workday.' },
        ],
        has_recommendations: true,
        timestamp: '2026-02-15T14:00:05Z',
      },
    ],
  },
]

const STARTER_CHIPS = [
  'I need a laptop for video editing under $1500',
  'What headphones are best for commuting?',
  'Recommend a beginner-friendly DSLR camera',
  'I am looking for a durable hiking backpack',
]

const FOLLOWUP_CHIPS = [
  'Compare these options',
  'Show me alternatives',
  'What about budget options?',
  'Tell me more about the first one',
]

// ─── Utilities ─────────────────────────────────────────────────────────────────
function generateId(): string {
  return Math.random().toString(36).substring(2) + Date.now().toString(36)
}

function formatTimestamp(iso: string): string {
  try {
    const d = new Date(iso)
    const now = new Date()
    const diff = now.getTime() - d.getTime()
    if (diff < 60000) return 'Just now'
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  } catch {
    return ''
  }
}

function truncateTitle(text: string, max: number = 36): string {
  if (text.length <= max) return text
  return text.slice(0, max) + '...'
}

// ─── Markdown Renderer ─────────────────────────────────────────────────────────
function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold">
        {part}
      </strong>
    ) : (
      part
    )
  )
}

function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-1.5">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### '))
          return (
            <h4 key={i} className="font-semibold text-sm mt-3 mb-1">
              {line.slice(4)}
            </h4>
          )
        if (line.startsWith('## '))
          return (
            <h3 key={i} className="font-semibold text-base mt-3 mb-1">
              {line.slice(3)}
            </h3>
          )
        if (line.startsWith('# '))
          return (
            <h2 key={i} className="font-bold text-lg mt-4 mb-2">
              {line.slice(2)}
            </h2>
          )
        if (line.startsWith('- ') || line.startsWith('* '))
          return (
            <li key={i} className="ml-4 list-disc text-sm leading-relaxed">
              {formatInline(line.slice(2))}
            </li>
          )
        if (/^\d+\.\s/.test(line))
          return (
            <li key={i} className="ml-4 list-decimal text-sm leading-relaxed">
              {formatInline(line.replace(/^\d+\.\s/, ''))}
            </li>
          )
        if (!line.trim()) return <div key={i} className="h-1" />
        return (
          <p key={i} className="text-sm leading-relaxed">
            {formatInline(line)}
          </p>
        )
      })}
    </div>
  )
}

// ─── Parse Agent Result ────────────────────────────────────────────────────────
function parseAgentResult(result: AIAgentResponse): AgentParsedResult {
  const fallback: AgentParsedResult = {
    response: '',
    recommendations: [],
    has_recommendations: false,
  }

  try {
    if (!result?.success || result?.response?.status !== 'success') {
      const msg = result?.response?.message ?? result?.error ?? 'An error occurred. Please try again.'
      return { ...fallback, response: msg }
    }

    let agentResult = result?.response?.result
    if (!agentResult) {
      return { ...fallback, response: result?.response?.message ?? '' }
    }

    // Handle string-wrapped JSON
    if (typeof agentResult === 'string') {
      try {
        agentResult = JSON.parse(agentResult)
      } catch {
        return { ...fallback, response: agentResult as string }
      }
    }

    let parsed = agentResult as Record<string, unknown>

    // Handle double-wrapped JSON
    if (typeof parsed?.response === 'string' && (parsed.response as string).startsWith('{')) {
      try {
        parsed = JSON.parse(parsed.response as string) as Record<string, unknown>
      } catch {
        // keep parsed as-is
      }
    }

    const responseText =
      (typeof parsed?.response === 'string' ? (parsed.response as string) : '') ||
      (typeof parsed?.text === 'string' ? (parsed.text as string) : '') ||
      (typeof parsed?.message === 'string' ? (parsed.message as string) : '') ||
      result?.response?.message ||
      ''

    const recommendations = Array.isArray(parsed?.recommendations)
      ? (parsed.recommendations as Recommendation[]).map((r) => ({
          product_name: r?.product_name ?? 'Unknown Product',
          description: r?.description ?? '',
          fit_reason: r?.fit_reason ?? '',
        }))
      : []

    const hasRec =
      typeof parsed?.has_recommendations === 'boolean'
        ? (parsed.has_recommendations as boolean)
        : recommendations.length > 0

    return {
      response: responseText,
      recommendations,
      has_recommendations: hasRec,
    }
  } catch {
    return { ...fallback, response: 'Failed to parse agent response.' }
  }
}

// ─── Product Recommendation Card ───────────────────────────────────────────────
function ProductCard({ rec, onAskMore }: { rec: Recommendation; onAskMore: (name: string) => void }) {
  return (
    <Card className="border border-border/50 bg-card/80 hover:shadow-md transition-all duration-200">
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
            <FiPackage className="w-5 h-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="font-serif font-semibold text-foreground text-sm mb-1">{rec.product_name}</h4>
            <p className="text-xs text-muted-foreground leading-relaxed mb-2">{rec.description}</p>
            <div className="flex items-start gap-1.5 mb-2">
              <Badge variant="secondary" className="text-xs font-normal shrink-0">Why it fits</Badge>
              <span className="text-xs text-muted-foreground leading-relaxed">{rec.fit_reason}</span>
            </div>
            <button
              onClick={() => onAskMore(rec.product_name)}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary/80 transition-colors"
            >
              Tell me more <FiChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// ─── Knowledge Base Panel ──────────────────────────────────────────────────────
function KnowledgeBaseSection() {
  const [docs, setDocs] = useState<RAGDocument[]>([])
  const [kbLoading, setKbLoading] = useState(false)
  const [kbError, setKbError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const loadDocs = useCallback(async () => {
    setKbLoading(true)
    setKbError(null)
    const result = await getDocuments(RAG_ID)
    if (result.success && Array.isArray(result.documents)) {
      setDocs(result.documents)
    } else {
      setKbError(result.error ?? 'Failed to load documents')
    }
    setKbLoading(false)
  }, [])

  useEffect(() => {
    loadDocs()
  }, [loadDocs])

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    setKbError(null)
    const result = await uploadAndTrainDocument(RAG_ID, file)
    if (result.success) {
      await loadDocs()
    } else {
      setKbError(result.error ?? 'Upload failed')
    }
    setUploading(false)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleDelete = async (fileName: string) => {
    setKbLoading(true)
    setKbError(null)
    const result = await deleteDocuments(RAG_ID, [fileName])
    if (result.success) {
      setDocs((prev) => prev.filter((d) => d.fileName !== fileName))
    } else {
      setKbError(result.error ?? 'Delete failed')
    }
    setKbLoading(false)
  }

  return (
    <div className="px-3 pb-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-semibold text-foreground/70 uppercase tracking-wider">Product Catalog</span>
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="inline-flex items-center gap-1 text-xs text-primary hover:text-primary/80 transition-colors disabled:opacity-50"
        >
          <FiUpload className="w-3 h-3" />
          {uploading ? 'Uploading...' : 'Upload'}
        </button>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.txt"
        onChange={handleUpload}
        className="hidden"
      />
      {kbError && (
        <p className="text-xs text-destructive mb-2 bg-destructive/10 rounded px-2 py-1">{kbError}</p>
      )}
      {kbLoading && docs.length === 0 ? (
        <div className="space-y-2">
          <div className="animate-pulse bg-muted rounded h-8 w-full" />
          <div className="animate-pulse bg-muted rounded h-8 w-3/4" />
        </div>
      ) : docs.length === 0 ? (
        <p className="text-xs text-muted-foreground italic">No documents uploaded yet. Upload product catalogs to enhance recommendations.</p>
      ) : (
        <div className="space-y-1.5 max-h-40 overflow-y-auto">
          {docs.map((doc, idx) => (
            <div
              key={doc.id ?? doc.fileName ?? idx}
              className="flex items-center justify-between gap-2 py-1.5 px-2 rounded bg-secondary/50 group"
            >
              <div className="flex items-center gap-2 min-w-0">
                <FiFile className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                <span className="text-xs text-foreground truncate">{doc.fileName}</span>
              </div>
              <button
                onClick={() => handleDelete(doc.fileName)}
                className="opacity-0 group-hover:opacity-100 text-destructive/70 hover:text-destructive transition-all"
                title="Delete document"
              >
                <FiTrash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Main Page ─────────────────────────────────────────────────────────────────
export default function Page() {
  // ─── State ─────────────────────────────────────────────────────────────
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null)
  const [inputValue, setInputValue] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [userId, setUserId] = useState('')
  const [showSampleData, setShowSampleData] = useState(false)
  const [showActivityPanel, setShowActivityPanel] = useState(false)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // ─── Active conversation ───────────────────────────────────────────────
  const activeConversation = useMemo(() => {
    const pool = showSampleData && conversations.length === 0 ? SAMPLE_CONVERSATIONS : conversations
    return pool.find((c) => c.id === activeConversationId) ?? null
  }, [conversations, activeConversationId, showSampleData])

  const currentSessionId = activeConversation?.sessionId ?? null

  // ─── Agent Activity Monitoring ─────────────────────────────────────────
  const agentActivity = useLyzrAgentEvents(currentSessionId)

  // ─── Init user ID ──────────────────────────────────────────────────────
  useEffect(() => {
    const stored = localStorage.getItem('product_rec_user_id')
    if (stored) {
      setUserId(stored)
    } else {
      const newId = 'user_' + generateId()
      localStorage.setItem('product_rec_user_id', newId)
      setUserId(newId)
    }
  }, [])

  // ─── Load conversations from localStorage ─────────────────────────────
  useEffect(() => {
    try {
      const stored = localStorage.getItem('product_rec_conversations')
      if (stored) {
        const parsed = JSON.parse(stored) as Conversation[]
        if (Array.isArray(parsed) && parsed.length > 0) {
          setConversations(parsed)
          setActiveConversationId(parsed[0].id)
        }
      }
    } catch {
      // ignore parse errors
    }
  }, [])

  // ─── Save conversations to localStorage ───────────────────────────────
  useEffect(() => {
    if (conversations.length > 0) {
      try {
        localStorage.setItem('product_rec_conversations', JSON.stringify(conversations))
      } catch {
        // storage full or unavailable
      }
    }
  }, [conversations])

  // ─── Auto scroll ───────────────────────────────────────────────────────
  const messagesLen = activeConversation?.messages?.length ?? 0
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messagesLen, isLoading])

  // ─── Auto-resize textarea ─────────────────────────────────────────────
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 120) + 'px'
    }
  }, [inputValue])

  // ─── Displayable conversations ────────────────────────────────────────
  const displayConversations = useMemo(() => {
    const pool = showSampleData && conversations.length === 0 ? SAMPLE_CONVERSATIONS : conversations
    if (!searchQuery.trim()) return pool
    const q = searchQuery.toLowerCase()
    return pool.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    )
  }, [conversations, searchQuery, showSampleData])

  // ─── New Chat ──────────────────────────────────────────────────────────
  const startNewChat = useCallback(() => {
    const newConvo: Conversation = {
      id: generateId(),
      title: 'New Conversation',
      sessionId: 'session_' + generateId(),
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    setConversations((prev) => [newConvo, ...prev])
    setActiveConversationId(newConvo.id)
    setInputValue('')
    agentActivity.reset()
  }, [agentActivity])

  // ─── Send message ─────────────────────────────────────────────────────
  const sendMessage = useCallback(
    async (text?: string) => {
      const msg = (text ?? inputValue).trim()
      if (!msg || isLoading) return

      let convoId = activeConversationId
      let sessionId = activeConversation?.sessionId ?? 'session_' + generateId()

      // Create a new conversation if none active
      if (!convoId || !activeConversation) {
        const newConvo: Conversation = {
          id: generateId(),
          title: truncateTitle(msg),
          sessionId,
          messages: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
        convoId = newConvo.id
        sessionId = newConvo.sessionId
        setConversations((prev) => [newConvo, ...prev])
        setActiveConversationId(convoId)
      }

      const userMessage: ChatMessage = {
        id: generateId(),
        role: 'user',
        content: msg,
        recommendations: [],
        has_recommendations: false,
        timestamp: new Date().toISOString(),
      }

      const capturedConvoId = convoId

      // Add user message
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== capturedConvoId) return c
          return {
            ...c,
            messages: [...c.messages, userMessage],
            updatedAt: new Date().toISOString(),
            title: c.messages.length === 0 ? truncateTitle(msg) : c.title,
          }
        })
      )

      setInputValue('')
      setIsLoading(true)
      agentActivity.setProcessing(true)

      try {
        const result = await callAIAgent(msg, AGENT_ID, {
          user_id: userId,
          session_id: sessionId,
        })

        const parsed = parseAgentResult(result)

        const assistantMessage: ChatMessage = {
          id: generateId(),
          role: 'assistant',
          content: parsed.response,
          recommendations: parsed.recommendations,
          has_recommendations: parsed.has_recommendations,
          timestamp: new Date().toISOString(),
        }

        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== capturedConvoId) return c
            return {
              ...c,
              messages: [...c.messages, assistantMessage],
              updatedAt: new Date().toISOString(),
            }
          })
        )
      } catch {
        const errorMessage: ChatMessage = {
          id: generateId(),
          role: 'assistant',
          content: 'Sorry, something went wrong while processing your request. Please try again.',
          recommendations: [],
          has_recommendations: false,
          timestamp: new Date().toISOString(),
          error: true,
        }
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== capturedConvoId) return c
            return {
              ...c,
              messages: [...c.messages, errorMessage],
              updatedAt: new Date().toISOString(),
            }
          })
        )
      } finally {
        setIsLoading(false)
        agentActivity.setProcessing(false)
      }
    },
    [inputValue, isLoading, activeConversationId, activeConversation, userId, agentActivity]
  )

  // ─── Handle Enter key ─────────────────────────────────────────────────
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  // ─── Delete conversation ──────────────────────────────────────────────
  const deleteConversation = useCallback(
    (convoId: string) => {
      setConversations((prev) => prev.filter((c) => c.id !== convoId))
      if (activeConversationId === convoId) {
        setActiveConversationId(null)
      }
    },
    [activeConversationId]
  )

  // ─── Messages to display ──────────────────────────────────────────────
  const messages = activeConversation?.messages ?? []
  const showWelcome = messages.length === 0

  // ─── Render ────────────────────────────────────────────────────────────
  return (
    <div className="flex h-screen w-full bg-background text-foreground overflow-hidden">
      {/* ── Sidebar ─────────────────────────────────────────────────────── */}
      <aside
        className={`flex-shrink-0 border-r border-border/30 bg-secondary/30 flex flex-col transition-all duration-300 ${sidebarOpen ? 'w-72' : 'w-0'} overflow-hidden`}
      >
        {/* Sidebar Header */}
        <div className="p-4 flex items-center justify-between border-b border-border/20 min-w-[288px]">
          <h2 className="font-serif font-bold text-lg text-foreground tracking-tight">Conversations</h2>
          <button
            onClick={() => setSidebarOpen(false)}
            className="p-1.5 rounded-md hover:bg-muted transition-colors text-muted-foreground"
          >
            <FiX className="w-4 h-4" />
          </button>
        </div>

        {/* New Chat Button */}
        <div className="p-3 min-w-[288px]">
          <button
            onClick={startNewChat}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-primary text-primary-foreground font-medium text-sm hover:bg-primary/90 transition-colors shadow-sm"
          >
            <FiPlus className="w-4 h-4" />
            New Chat
          </button>
        </div>

        {/* Search */}
        <div className="px-3 pb-3 min-w-[288px]">
          <div className="relative">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search conversations..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-muted/50 border border-border/20 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
            />
          </div>
        </div>

        {/* Conversation List */}
        <div className="flex-1 overflow-y-auto px-2 min-w-[288px]">
          {displayConversations.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-6 px-3">No conversations yet. Start a new chat to begin!</p>
          ) : (
            <div className="space-y-1">
              {displayConversations.map((convo) => (
                <div
                  key={convo.id}
                  className={`group flex items-center gap-2 px-3 py-2.5 rounded-lg cursor-pointer transition-all ${activeConversationId === convo.id ? 'bg-primary/10 border border-primary/20' : 'hover:bg-muted/60 border border-transparent'}`}
                  onClick={() => {
                    setActiveConversationId(convo.id)
                    agentActivity.reset()
                  }}
                >
                  <FiMessageSquare className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{convo.title}</p>
                    <p className="text-xs text-muted-foreground">{formatTimestamp(convo.updatedAt)}</p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      deleteConversation(convo.id)
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-destructive/10 text-destructive/60 hover:text-destructive transition-all"
                    title="Delete conversation"
                  >
                    <FiTrash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <Separator className="bg-border/20 min-w-[288px]" />

        {/* Knowledge Base Section */}
        <div className="pt-3 min-w-[288px]">
          <KnowledgeBaseSection />
        </div>

        {/* Agent Info */}
        <div className="p-3 border-t border-border/20 min-w-[288px]">
          <div className="flex items-center gap-2 px-2 py-2 rounded-lg bg-muted/40">
            <div className={`w-2 h-2 rounded-full flex-shrink-0 ${isLoading ? 'bg-accent animate-pulse' : 'bg-green-500'}`} />
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground truncate">Product Recommendation Agent</p>
              <p className="text-[10px] text-muted-foreground font-mono">ID: {AGENT_ID.slice(0, 12)}...</p>
            </div>
          </div>
        </div>
      </aside>

      {/* ── Main Chat Panel ─────────────────────────────────────────────── */}
      <main className="flex-1 flex flex-col min-w-0">
        {/* Chat Header */}
        <header className="h-14 flex items-center justify-between px-4 border-b border-border/20 bg-card/50 flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {!sidebarOpen && (
              <button
                onClick={() => setSidebarOpen(true)}
                className="p-2 rounded-md hover:bg-muted transition-colors text-muted-foreground flex-shrink-0"
              >
                <FiMenu className="w-5 h-5" />
              </button>
            )}
            <div className="min-w-0">
              <h1 className="font-serif font-bold text-foreground text-base truncate">
                {activeConversation?.title ?? 'Product Recommendations'}
              </h1>
              {agentActivity.lastThinkingMessage && isLoading && (
                <p className="text-xs text-muted-foreground truncate max-w-sm animate-pulse">
                  {agentActivity.lastThinkingMessage}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-3 flex-shrink-0">
            {/* Sample Data Toggle */}
            <label className="flex items-center gap-2 cursor-pointer">
              <span className="text-xs text-muted-foreground whitespace-nowrap">Sample Data</span>
              <button
                role="switch"
                aria-checked={showSampleData}
                onClick={() => {
                  const next = !showSampleData
                  setShowSampleData(next)
                  if (next && conversations.length === 0) {
                    setActiveConversationId(SAMPLE_CONVERSATIONS[0]?.id ?? null)
                  }
                }}
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${showSampleData ? 'bg-primary' : 'bg-muted'}`}
              >
                <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${showSampleData ? 'translate-x-[18px]' : 'translate-x-[3px]'}`} />
              </button>
            </label>
            {/* Agent Activity Toggle */}
            <button
              onClick={() => setShowActivityPanel((v) => !v)}
              className={`p-2 rounded-md transition-colors text-sm ${showActivityPanel ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted'}`}
              title="Agent Activity"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>
            </button>
          </div>
        </header>

        {/* Chat Body */}
        <div className="flex-1 flex overflow-hidden">
          {/* Messages Area */}
          <div className="flex-1 flex flex-col min-w-0">
            <ScrollArea className="flex-1">
              <div className="max-w-3xl mx-auto px-4 py-6">
                {showWelcome ? (
                  /* ── Welcome State ──────────────────────────────────── */
                  <div className="flex flex-col items-center justify-center min-h-[60vh] text-center">
                    <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mb-6 shadow-sm">
                      <FiPackage className="w-8 h-8 text-primary" />
                    </div>
                    <h2 className="font-serif text-2xl font-bold text-foreground mb-2">
                      Product Recommendation Assistant
                    </h2>
                    <p className="text-muted-foreground text-sm max-w-md mb-8 leading-relaxed">
                      Describe what you are looking for, and I will suggest the best products tailored to your needs, preferences, and budget.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2 max-w-lg">
                      {STARTER_CHIPS.map((chip) => (
                        <button
                          key={chip}
                          onClick={() => sendMessage(chip)}
                          disabled={isLoading}
                          className="px-4 py-2 rounded-full border border-border/40 bg-card hover:bg-primary/5 hover:border-primary/30 text-sm text-foreground transition-all duration-200 shadow-sm hover:shadow disabled:opacity-50"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  /* ── Messages ───────────────────────────────────────── */
                  <div className="space-y-6">
                    {messages.map((message) => (
                      <div
                        key={message.id}
                        className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
                      >
                        {message.role === 'user' ? (
                          /* User Message */
                          <div className="max-w-[80%]">
                            <div className="bg-primary text-primary-foreground rounded-2xl rounded-br-sm px-4 py-3 shadow-sm">
                              <p className="text-sm leading-relaxed">{message.content}</p>
                            </div>
                            <p className="text-[10px] text-muted-foreground mt-1 text-right">
                              {formatTimestamp(message.timestamp)}
                            </p>
                          </div>
                        ) : (
                          /* Assistant Message */
                          <div className="max-w-[85%] flex gap-3">
                            <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center mt-1">
                              <FiPackage className="w-4 h-4 text-primary" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className={`rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm ${message.error ? 'bg-destructive/10 border border-destructive/20' : 'bg-card border border-border/20'}`}>
                                {renderMarkdown(message.content)}
                              </div>

                              {/* Product Recommendations */}
                              {message.has_recommendations && Array.isArray(message.recommendations) && message.recommendations.length > 0 && (
                                <div className="mt-3 space-y-2">
                                  {message.recommendations.map((rec, idx) => (
                                    <ProductCard
                                      key={rec.product_name + '-' + idx}
                                      rec={rec}
                                      onAskMore={(name) => sendMessage(`Tell me more about ${name}`)}
                                    />
                                  ))}
                                </div>
                              )}

                              <p className="text-[10px] text-muted-foreground mt-1.5">
                                {formatTimestamp(message.timestamp)}
                              </p>

                              {/* Follow-up chips on last assistant message */}
                              {message.id === messages[messages.length - 1]?.id && message.role === 'assistant' && !isLoading && (
                                <div className="flex flex-wrap gap-1.5 mt-3">
                                  {FOLLOWUP_CHIPS.map((chip) => (
                                    <button
                                      key={chip}
                                      onClick={() => sendMessage(chip)}
                                      className="px-3 py-1.5 rounded-full border border-border/40 bg-background hover:bg-primary/5 hover:border-primary/30 text-xs text-foreground transition-all"
                                    >
                                      {chip}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}

                    {/* Typing indicator */}
                    {isLoading && (
                      <div className="flex justify-start">
                        <div className="flex gap-3">
                          <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center mt-1">
                            <FiPackage className="w-4 h-4 text-primary animate-pulse" />
                          </div>
                          <div className="bg-card border border-border/20 rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm">
                            <div className="flex items-center gap-1.5">
                              <div className="w-2 h-2 rounded-full bg-muted-foreground/40 animate-bounce" style={{ animationDelay: '0ms' }} />
                              <div className="w-2 h-2 rounded-full bg-muted-foreground/40 animate-bounce" style={{ animationDelay: '150ms' }} />
                              <div className="w-2 h-2 rounded-full bg-muted-foreground/40 animate-bounce" style={{ animationDelay: '300ms' }} />
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    <div ref={messagesEndRef} />
                  </div>
                )}
              </div>
            </ScrollArea>

            {/* Input Bar */}
            <div className="border-t border-border/20 bg-card/50 p-4 flex-shrink-0">
              <div className="max-w-3xl mx-auto">
                <div className="flex items-end gap-3 bg-background border border-border/30 rounded-xl px-4 py-2 shadow-sm focus-within:ring-1 focus-within:ring-primary/50 focus-within:border-primary/30 transition-all">
                  <textarea
                    ref={textareaRef}
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Describe what you are looking for..."
                    rows={1}
                    disabled={isLoading}
                    className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground resize-none focus:outline-none min-h-[24px] max-h-[120px] py-1 leading-relaxed disabled:opacity-50"
                  />
                  <button
                    onClick={() => sendMessage()}
                    disabled={isLoading || !inputValue.trim()}
                    className="flex-shrink-0 p-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <FiSend className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-[10px] text-muted-foreground text-center mt-2">
                  Press Enter to send, Shift+Enter for new line
                </p>
              </div>
            </div>
          </div>

          {/* Agent Activity Panel */}
          {showActivityPanel && (
            <div className="w-80 border-l border-border/20 bg-card/30 flex-shrink-0 overflow-y-auto">
              <div className="p-3 border-b border-border/20 flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground/70 uppercase tracking-wider">Agent Activity</span>
                <button
                  onClick={() => setShowActivityPanel(false)}
                  className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground"
                >
                  <FiX className="w-3.5 h-3.5" />
                </button>
              </div>
              <AgentActivityPanel
                isConnected={agentActivity.isConnected}
                events={agentActivity.events}
                thinkingEvents={agentActivity.thinkingEvents}
                lastThinkingMessage={agentActivity.lastThinkingMessage}
                activeAgentId={agentActivity.activeAgentId}
                activeAgentName={agentActivity.activeAgentName}
                isProcessing={agentActivity.isProcessing}
                className="border-0 rounded-none shadow-none"
              />
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
