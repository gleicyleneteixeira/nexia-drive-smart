import { createFileRoute, Link, useLocation } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchLibraryItems, type LibraryItem } from "@/lib/library";
import { Book, ExternalLink, Lock, FileText, BookOpen, Loader2, Play, Image as ImageIcon, X, Headphones, Download } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { NativePdfModal } from "@/components/NativePdfModal";
import { baixarArquivo, nomeArquivoPdf } from "@/lib/download";

export const Route = createFileRoute("/biblioteca")({
  component: BibliotecaPage,
  head: () => ({
    meta: [
      { title: "Aulas e materiais — Nexia DETRAN" },
      { name: "description", content: "Livros, apostilas e materiais complementares para sua prova do DETRAN." },
    ],
  }),
});

// Feed da Galeria: lista vertical, do mais novo para o mais antigo, com
// filtro por tipo estilo WhatsApp (Todos / Imagens / Vídeos / Documentos).
// A postagem continua no painel admin — aqui só exibimos o que vem do Supabase.
function BibliotecaPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["library", "published"],
    queryFn: () => fetchLibraryItems(false),
  });

  const [moduleTab, setModuleTab] = useState<"all" | "teorico" | "psicotecnico" | "direcao">("all");
  const [typeTab, setTypeTab] = useState<"all" | "images" | "videos" | "docs">("all");

  // Filtro de módulo vem da URL (?module_type=teorico|psicotecnico|direcao)
  // e é reaplicado a cada mudança: assim "Estudar" cai direto no material
  // da categoria escolhida, mesmo já estando na biblioteca.
  const location = useLocation();
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const mod = params.get("module_type") || params.get("category");
    setModuleTab(mod === "teorico" || mod === "psicotecnico" || mod === "direcao" ? mod : "all");
  }, [location.search]);

  // Feed: mais novo primeiro (created_at desc). O fetch já ordena por
  // sort_order + created_at, mas o feed manda a data: reordena aqui.
  const items = (data ?? [])
    .filter((i) => {
      if (moduleTab !== "all" && i.module_type !== moduleTab) return false;
      if (typeTab === "images") return i.item_type === "image" || i.item_type === "carousel";
      if (typeTab === "videos") return i.item_type === "video";
      if (typeTab === "docs") return i.item_type === "pdf" || i.item_type === "heyzine" || i.item_type === "link";
      return true;
    })
    .sort((a, b) => {
      const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
      const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
      if (tb !== ta) return tb - ta;
      return (a.sort_order ?? 0) - (b.sort_order ?? 0);
    });

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 md:py-12 space-y-6">
      <header>
        <p className="text-sm uppercase tracking-widest text-primary-glow font-semibold">Aulas e materiais</p>
        <h1 className="text-3xl md:text-5xl font-display font-bold mt-2">
          Galerias de <span className="gradient-text">aulas e materiais</span>
        </h1>
        <p className="text-muted-foreground mt-2 max-w-2xl text-sm md:text-base">
          Livrinhos virtuais, apostilas, vídeos e conteúdo premium pra turbinar sua aprovação.
        </p>

        {/* Filtro por módulo */}
        <div className="flex gap-1.5 p-1 rounded-xl bg-background/50 border border-border/20 self-start shrink-0 mt-6 w-fit">
          <button
            onClick={() => setModuleTab("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              moduleTab === "all"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Tudo
          </button>
          <button
            onClick={() => setModuleTab("teorico")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
              moduleTab === "teorico"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <span>📘</span> Teórico
          </button>
          <button
            onClick={() => setModuleTab("psicotecnico")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
              moduleTab === "psicotecnico"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <span>🧠</span> Psico
          </button>
          <button
            onClick={() => setModuleTab("direcao")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
              moduleTab === "direcao"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <span>🚗</span> Direção
          </button>
        </div>

        {/* Filtro por tipo — estilo WhatsApp: Todos / Imagens / Vídeos / Documentos */}
        <div className="flex gap-1.5 p-1 rounded-xl bg-background/50 border border-border/20 self-start shrink-0 mt-3 w-fit flex-wrap">
          <button
            onClick={() => setTypeTab("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              typeTab === "all"
                ? "bg-success text-success-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Todos
          </button>
          <button
            onClick={() => setTypeTab("images")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
              typeTab === "images"
                ? "bg-success text-success-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ImageIcon className="h-3 w-3" /> Imagens
          </button>
          <button
            onClick={() => setTypeTab("videos")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
              typeTab === "videos"
                ? "bg-success text-success-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Play className="h-3 w-3" /> Vídeos
          </button>
          <button
            onClick={() => setTypeTab("docs")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
              typeTab === "docs"
                ? "bg-success text-success-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileText className="h-3 w-3" /> Documentos
          </button>
        </div>
      </header>

      {isLoading && (
        <div className="flex items-center justify-center py-20 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin mr-2" /> Carregando...
        </div>
      )}
      {error && <p className="text-destructive">Erro ao carregar biblioteca.</p>}

      {!isLoading && items.length === 0 && (
        <div className="glass rounded-3xl p-12 text-center">
          <Book className="h-12 w-12 mx-auto text-muted-foreground mb-3" />
          <p className="text-muted-foreground">Nenhum item disponível ainda.</p>
        </div>
      )}

      {/* Feed vertical: um post por item, do mais novo para o mais antigo */}
      <div className="space-y-5">
        {items.map((item) => (
          <FeedPost key={item.id} item={item} />
        ))}
      </div>
    </div>
  );
}

/** ID do YouTube em qualquer formato de link (watch, youtu.be, shorts, embed, live). */
function youtubeIdDe(url: string): string | null {
  const m = url.match(
    /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/,
  );
  return m ? m[1] : null;
}

function formatData(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
}

function FeedPost({ item }: { item: LibraryItem }) {
  const [showLightbox, setShowLightbox] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const isVideo = item.item_type === "video";
  const isImage = item.item_type === "image";
  const isCarousel = item.item_type === "carousel";
  const isAudio = item.item_type === "audio";
  const isPdf = item.item_type === "pdf";
  const isHeyzine = item.item_type === "heyzine";
  const isLink = item.item_type === "link";
  const cover = item.cover_url || (isImage || isCarousel ? item.url : null);
  const Icon = isCarousel ? BookOpen : isAudio ? Headphones : isImage ? ImageIcon : isVideo ? Play : isPdf ? BookOpen : isHeyzine ? FileText : ExternalLink;
  const typeLabel = isCarousel ? "Carrossel" : isAudio ? "Áudio" : isImage ? "Imagem" : isVideo ? "Vídeo" : isPdf ? "Livrinho" : isHeyzine ? "Flipbook" : "Link";

  // Vídeo inline: YouTube embutido, arquivo direto em <video>, resto abre fora.
  // Pago NÃO toca inline: mostra só a capa com o cadeado (mesma regra do card antigo).
  const locked = item.is_paid;
  const youtubeId = isVideo ? youtubeIdDe(item.url || "") : null;
  const isDirectVideo = isVideo && /\.(mp4|webm|mov|m4v)(\?|$)/i.test(item.url || "");
  const videoInline = !locked && (youtubeId || isDirectVideo);

  // Download direto só de PDF gratuito (premium continua bloqueado).
  const podeBaixar = isPdf && !item.is_paid && !!item.url;

  const handleOpen = (e: React.MouseEvent) => {
    if (item.is_paid) {
      e.preventDefault();
      alert("Conteúdo premium — em breve disponível para compra.");
      return;
    }
    if (isImage && !item.narrated) {
      e.preventDefault();
      setShowLightbox(true);
      return;
    }
    if (isPdf) {
      e.preventDefault();
      setShowPdfModal(true);
      return;
    }
  };

  const handleDownload = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    void baixarArquivo(item.url, nomeArquivoPdf(item.title));
  };

  // Link do post: carrossel/flipbook/imagem narrada abrem o visualizador;
  // vídeo não embutível abre fora; o resto abre no próprio post.
  const href = isCarousel || (isImage && item.narrated)
    ? `/biblioteca/${item.id}`
    : isVideo && !videoInline
      ? item.url
      : undefined;
  const target = isVideo && !videoInline ? "_blank" : undefined;
  const rel = isVideo && !videoInline ? "noreferrer" : undefined;

  return (
    <article className="glass rounded-3xl overflow-hidden">
      {/* Cabeçalho do post */}
      <div className="flex items-center justify-between gap-3 px-4 pt-4 md:px-5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2 py-1 rounded-lg glass text-xs font-medium shrink-0">
            {typeLabel}
          </span>
          {formatData(item.created_at) && (
            <span className="text-xs text-muted-foreground shrink-0">{formatData(item.created_at)}</span>
          )}
        </div>
        {item.is_paid && (
          <span className="px-2 py-1 rounded-lg bg-warning/90 text-warning-foreground text-xs font-bold flex items-center gap-1 shrink-0">
            <Lock className="h-3 w-3" />
            R$ {((item.price_cents ?? 0) / 100).toFixed(2)}
          </span>
        )}
      </div>

      {/* Título + descrição */}
      <div className="px-4 pt-3 md:px-5">
        <h2 className="font-semibold leading-tight text-base md:text-lg">{item.title}</h2>
        {item.description && (
          <p className="text-sm text-muted-foreground mt-1 leading-relaxed">{item.description}</p>
        )}
      </div>

      {/* Prévia grande */}
      <div className="px-4 pt-3 pb-4 md:px-5 md:pb-5">
        {isVideo && videoInline ? (
          <div className="w-full aspect-video rounded-2xl overflow-hidden bg-black">
            {youtubeId ? (
              <iframe
                src={`https://www.youtube.com/embed/${youtubeId}`}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                title={item.title}
              />
            ) : (
              <video controls preload="metadata" src={item.url} className="w-full h-full" />
            )}
          </div>
        ) : isAudio && !locked ? (
          <div className="rounded-2xl border border-border bg-secondary/40 p-4">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-11 h-11 rounded-full gradient-primary flex items-center justify-center shrink-0 shadow-glow">
                <Headphones className="h-5 w-5 text-primary-foreground" />
              </div>
              <p className="text-sm font-medium">Ouvir áudio</p>
            </div>
            <audio controls preload="metadata" src={item.url} className="w-full" />
          </div>
        ) : isLink ? (
          locked ? (
            <button
              type="button"
              onClick={handleOpen}
              className="w-full flex items-center gap-3 rounded-2xl border border-border bg-secondary/40 p-4 hover:bg-accent/30 transition-colors cursor-pointer text-left"
            >
              <Lock className="h-8 w-8 text-warning shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium truncate">{item.url}</span>
                <span className="block text-xs text-muted-foreground">Conteúdo premium</span>
              </span>
            </button>
          ) : (
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-3 rounded-2xl border border-border bg-secondary/40 p-4 hover:bg-accent/30 transition-colors"
            >
              <ExternalLink className="h-8 w-8 text-primary shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium truncate">{item.url}</span>
                <span className="block text-xs text-muted-foreground">Abrir site em nova aba</span>
              </span>
            </a>
          )
        ) : (
          <a
            href={href}
            target={target}
            rel={rel}
            onClick={handleOpen}
            className="group block relative rounded-2xl overflow-hidden bg-gradient-to-br from-primary/20 to-primary-glow/20 cursor-pointer"
          >
            {cover ? (
              <img src={cover} alt={item.title} className="w-full max-h-[420px] object-cover" />
            ) : (
              <div className="w-full aspect-[16/9] flex items-center justify-center">
                <Icon className="h-16 w-16 text-primary/50" />
              </div>
            )}
            {(isVideo || isImage) && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                <div className="w-14 h-14 rounded-full bg-black/60 flex items-center justify-center">
                  {isVideo ? (
                    <Play className="h-6 w-6 text-white ml-0.5" fill="white" />
                  ) : (
                    <ImageIcon className="h-6 w-6 text-white" />
                  )}
                </div>
              </div>
            )}
            {(isCarousel || isHeyzine) && (
              <div className="absolute bottom-3 right-3 px-2 py-1 rounded-lg bg-black/60 text-white text-xs font-medium flex items-center gap-1">
                <BookOpen className="h-3 w-3" /> Abrir
              </div>
            )}
            {podeBaixar && (
              <button
                type="button"
                onClick={handleDownload}
                aria-label={`Baixar ${item.title} em PDF`}
                title="Baixar PDF"
                className="absolute bottom-2 right-2 z-10 p-2 rounded-full bg-black/45 text-white/80 backdrop-blur-md border border-white/10 hover:bg-black/75 hover:text-white transition-colors cursor-pointer"
              >
                <Download className="h-4 w-4" />
              </button>
            )}
          </a>
        )}

        {/* Ações do post */}
        <div className="flex items-center gap-2 mt-3">
          {isPdf && !item.is_paid && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                setShowPdfModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl gradient-primary text-primary-foreground text-sm font-semibold shadow-glow cursor-pointer"
            >
              <BookOpen className="h-4 w-4" /> Ler livrinho
            </button>
          )}
          {isPdf && item.is_paid && (
            <button
              type="button"
              onClick={handleOpen}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-border bg-secondary/50 text-sm font-semibold text-muted-foreground cursor-pointer"
            >
              <Lock className="h-4 w-4" /> Conteúdo premium
            </button>
          )}
          {isCarousel && (
            <Link
              to="/biblioteca/$id"
              params={{ id: item.id }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl gradient-primary text-primary-foreground text-sm font-semibold shadow-glow"
            >
              <BookOpen className="h-4 w-4" /> Ver carrossel
            </Link>
          )}
          {isHeyzine && (
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl gradient-primary text-primary-foreground text-sm font-semibold shadow-glow"
            >
              <ExternalLink className="h-4 w-4" /> Abrir flipbook
            </a>
          )}
          {isImage && item.narrated && (
            <Link
              to="/biblioteca/$id"
              params={{ id: item.id }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl gradient-primary text-primary-foreground text-sm font-semibold shadow-glow"
            >
              <BookOpen className="h-4 w-4" /> Ver com narração
            </Link>
          )}
        </div>
      </div>

      <AnimatePresence>
        {showLightbox && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
            onClick={() => setShowLightbox(false)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="relative max-w-4xl max-h-[90vh] w-full"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setShowLightbox(false)}
                className="absolute -top-3 -right-3 z-10 w-8 h-8 rounded-full bg-background/80 flex items-center justify-center hover:bg-background transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
              <img
                src={item.url || item.cover_url || ""}
                alt={item.title}
                className="w-full h-full object-contain rounded-xl"
              />
              <div className="mt-3 text-center">
                <h3 className="font-semibold text-white">{item.title}</h3>
                {item.description && (
                  <p className="text-sm text-white/70 mt-1">{item.description}</p>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {showPdfModal && (
        <NativePdfModal
          pdfUrl={item.url || ""}
          title={item.title}
          onClose={() => setShowPdfModal(false)}
        />
      )}
    </article>
  );
}
