import { createFileRoute } from "@tanstack/react-router";
import { SimuladoPreTeste } from "@/components/SimuladoPreTeste";

// Pré-teste por link: rota própria, não listada em nenhum menu, aba ou tela.
// Só abre com o código certo na URL (ex.: /pre-teste/pt-mmUEuUz9F1gb).
export const Route = createFileRoute("/pre-teste/$codigo")({
  component: PreTestePage,
});

function PreTestePage() {
  const { codigo } = Route.useParams();
  return <SimuladoPreTeste codigo={codigo} />;
}
