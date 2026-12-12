import { createFileRoute } from "@tanstack/react-router";
import { SimuladoPreTeste } from "@/components/SimuladoPreTeste";

// Pré-teste por link: rota própria, não listada em nenhum menu, aba ou tela.
// Só abre com um link válido gerado na aba Pré-teste do admin (vale 24h).
export const Route = createFileRoute("/pre-teste/$codigo")({
  component: PreTestePage,
});

function PreTestePage() {
  const { codigo } = Route.useParams();
  return <SimuladoPreTeste codigo={codigo} />;
}
