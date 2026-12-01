# Árvore da carteira — Beta

A aba Árvore da carteira usa a base de cobrança importada no escopo salvo e a base financeira de
`portfolioAnalytics`. A apresentação foi restaurada em SVG 2D na branch
`arvore-saude-carteira`.

## Leitura

- Galhos iluminados representam obras, com empresa, código e descrição.
- Conforme a escolha do usuário, a cor e o brilho comparam o principal vencido
  da obra com o maior principal vencido da carteira. A escala contínua
  passa por verde suave, verde-amarelado, amarelo, laranja e vermelho.
  A espessura também varia pelo principal vencido, dentro de limites visuais.
- A participação no vencido representa o principal vencido da obra dividido
  pelo principal vencido da carteira. A cor segue a escala relativa
  à maior obra. Dias de atraso e contagens de contratos permanecem no painel.
- Obras em conferência ficam cinzas quando não têm atraso operacional.
- Verde também representa exposição menor na escala relativa ao maior saldo.
- A consulta é voltada aos contratos inadimplentes e não traz a carteira
  completa da empresa. A árvore não exibe uma taxa de inadimplência, pois
  faltam os contratos adimplentes para compor esse denominador. Não se estima
  essa taxa a partir da base de cobrança. A participação no vencido compara
  somente os valores em atraso dentro da base importada. A contagem de
  contratos também se refere à base importada. Essa limitação aparece
  nos detalhes da obra e na explicação abaixo do mapa. A aba identifica a
  visualização; o título próprio da árvore e a introdução acima dos indicadores foram
  removidos para reduzir a altura do cabeçalho.
- Tronco, raízes, galhos estruturais e folhas são ilustrativos.
- Ramificações secundárias e terciárias pertencem às respectivas obras.
  As folhas acompanham os pontos e tangentes das curvas de cada galho.
- Algumas obras têm um ramo principal e outras dois ou três, conforme uma
  variação determinística do identificador da obra. A distribuição se mantém
  estável durante seleção e atualização. O ramo de entrada conserva a largura
  financeira existente. Após a bifurcação, essa largura é repartida entre os
  filhos, limitando a soma dos quadrados das larguras à seção do pai.
  Todos os ramos da mesma obra selecionam seus mesmos indicadores e contratos.

Cada página mostra até oito obras. Os totais incluem todo o recorte.
Selecionar um galho ou cartão apresenta os valores da obra dentro do mapa,
incluindo principal vencido, participação na carteira, contratos em atraso,
maior atraso e valor e proporção do vencido da obra em contratos com 55+ dias
de atraso. Essa faixa usa o atraso do contrato agregado nas análises existentes.
A visão geral ocupa toda a área do mapa. O botão transparente Ver contratos
desta obra, com borda iluminada, abre uma lista lateral na própria aba.
Os rótulos dos indicadores têm um botão de informação alinhado antes do texto que abre explicações
ao clicar ou usar o teclado. “Principal
vencido corrigido” usa principal mais correção por índices, sem juros e multa.
“Em atraso / acompanhados” compara o atraso confirmado com todos os contratos
acompanhados da obra, inclusive os preservados de importações anteriores;
a diferença não comprova pagamento. O grupo de 55 dias ou mais soma todo o
vencido dos contratos cujo maior atraso atinge esse limite, incluindo parcelas
mais recentes. Sua porcentagem usa o vencido total da própria obra.
Os contratos são ordenados por dias de atraso decrescentes, com desempate por
número do contrato e identificador. A lista mostra vinte contratos por página
e cada linha expande seus dados. O painel desliza pela lateral com entrada de
420 ms e saída de 260 ms. Permanece montado até o fim da saída, inclusive ao
selecionar outra obra ou voltar à visão geral. Uma nova abertura interrompe o
fechamento pendente. Movimento reduzido usa 1 ms para concluir o ciclo sem
deslocamento perceptível.
O painel tem altura de até 72% da janela, limitada a 720 px. Cabeçalho e
paginação permanecem fora da região rolável, com rolagem própria na lista.
Nomes e identificadores longos podem quebrar linha. No desktop, o painel
acompanha a rolagem com posicionamento sticky.
A busca e os filtros de empresa, obra e situação são ocultados e ignorados nesta
aba. Exclusões e o escopo configurado continuam aplicados.

## Apresentação e interação

A área da aba ocupa a largura disponível. A árvore usa até 1320 px e o painel
de contratos dispõe de uma coluna própria de 380 px no desktop. O enquadramento
SVG remove margens externas. A área principal usa gradiente radial transparente
para se integrar ao fundo da página, com o fundo do SVG transparente.
O elemento externo permite transbordamento e não recorta a entrada do painel.
A composição frontal usa a silhueta ramificada original, fundo escuro e feixes
luminosos que percorrem os galhos. A seleção realça a obra e reduz a opacidade
dos demais galhos. A seleção aproxima a região do galho em 38%, com transição
2D de 950 ms e deslocamento discreto do fundo para parallax.
Clique no fundo, Esc e Voltar à visão geral restauram a composição.
O tronco é a raiz de uma hierarquia de curvas Bézier cúbicas. Cada filho
herda posição, tangente, largura e distância percorrida no ponto de bifurcação.
Os filamentos usam o ramo pai efetivamente desenhado e começam na posição exata
da fibra herdada. A mudança de espessura acompanha a direção de entrada da fibra.
O percurso completo da base à ponta é contínuo. A renderização agrupa cada trecho
compartilhado uma única vez até o filho mais distante, evitando linhas repetidas.
O cache de fibras é associado à geometria por WeakMap. Percursos completos para
inspeção são produzidos sob demanda.
O espaço ocupado pelas fibras afunila conforme a estrutura se divide.
A cor transita da tonalidade local do tronco para a cor financeira da obra.
As cores preenchem os filamentos finos, intercalados com fibras neutras.
A superfície estrutural tem opacidade de 6%. A cena usa caminhos agrupados
e pulsos com núcleo e halo por espessura, sem filtros de blur ou recortes por ramo.
A base desaparece gradualmente sobre o fundo. Filamentos finos acompanham as
curvas e a espessura dos ramos. As folhas se prolongam a partir da tangente das
pontas, com nervuras alinhadas. As subdivisões mantêm curvas mais fechadas.
Os ramos largos recebem até nove filamentos finos, que acompanham a largura
variável da geometria. As folhas preservam suas nervuras estáticas.
O ponto móvel tem núcleo branco frio e halo discreto, independente das cores financeiras.
Os pulsos ficam no tronco e nos galhos principais na visão geral. Ao selecionar,
permanecem no tronco, no galho selecionado e em duas subdivisões dele.
Os pontos se espaçam por 360 unidades e repetem a cada 3,6 segundos, a
100 unidades do SVG por segundo,
com fase determinada pela distância acumulada desde a base. Essa distância
sincroniza a passagem da luz do pai para os filhos.
Dois leques de galhos estruturais e folhas preenchem a copa inferior.
Ramos e folhas estáticos reutilizam sua renderização durante a seleção.
Os nomes das obras na visão geral usam caixa alta, peso 400 e branco suave.
Os indicadores usam peso 300. A densidade
e a distribuição se adaptam à quantidade de obras na página, até oito por vez.
Folhas e ramificações são agrupadas por obra. A estrutura de fundo usa três
caminhos compartilhados. Selecionar uma obra não altera atributos geométricos.

Os indicadores aparecem junto ao nome da obra na seleção, com os dados completos
no DOM desde o primeiro quadro. CSS revela cada linha em 260 ms com intervalos de
55 ms, concluindo em até 645 ms. Trocar a obra substitui os textos e cancela a
apresentação anterior. Os textos têm fundo escuro semitransparente a 78%, caixa alta e peso 300.
Eles ficam ao lado externo da ponta selecionada. Em telas estreitas, ficam abaixo do mapa.
Movimento reduzido e pausa desativam a digitação.
Na bifurcação principal, os filamentos acompanham um trecho do ramo pai e
herdam sua largura local antes de se abrirem gradualmente para o filho.
Os galhos de cada lado herdam faixas distintas do tronco para suavizar o encontro.

O SVG oferece seleção por clique, Enter e espaço. Pausar animação congela os
feixes na posição atual. A preferência por movimento reduzido desativa os feixes.
A implementação utiliza SVG e CSS, com dimensões responsivas.

## Validação

Os testes de `tree.test.ts` cobrem cor, limites das curvas, posição e tangência
nas junções, afunilamento, distância compartilhada do fluxo, conferência e contratos
sem atraso operacional. `analytics.test.ts` verifica a base financeira reutilizada.
A renderização estática permite inspecionar a composição com dados de demonstração.

Em 30/11/2026, testes Chromium headless com oito obras visíveis e seis seleções
consecutivas compararam a versão anterior e a otimizada. A cena caiu de 8.352
elementos SVG e 21 filtros para cerca de 192 elementos e zero filtros na seleção final.
No ensaio final, o percentil 95 dos intervalos entre quadros ficou em 16,7 ms,
sem tarefas longas. Uma medição intermediária registrou 33,4 ms. O ensaio
anterior às otimizações registrou 200 ms e diversas tarefas longas.
Esses resultados descrevem o ambiente de teste, sem garantir 60 FPS em produção.
Foram verificados troca rápida de indicadores, valores completos imediatamente,
ausência de alterações nos caminhos durante seleção, limites do cartão em desktop,
apresentação móvel, teclado, retorno pelo fundo, pausa e movimento reduzido.
Também foram verificadas abertura e fechamento da lista interna, expansão de
contratos, ordenação decrescente de atrasos e navegação de 45 contratos em três
páginas, em desktop e celular.
Após a introdução das copas com um a três ramos por obra, a geometria principal
também foi agrupada por obra. O teste de seis seleções registrou 206 elementos
SVG, zero filtros, percentil 95 de 16,8 ms e ausência de tarefas longas.
Após corrigir os percursos das fibras, o teste de seleções pelos galhos registrou
230 elementos, percentil 95 de 16,8 ms e ausência de tarefas longas. O teste de
seleção pelos cards registrou percentil 95 de 16,8 ms e máximo de 33,3 ms.
Os testes cobrem a estabilidade da variação, tangência da bifurcação e divisão
da largura financeira entre os filhos.

A visualização é experimental e compara volumes financeiros em atraso.

## Refinamento visual — 01/12/2026

Rótulos sem caixa de fundo nem bolinha, em cinza claro e peso leve, com empresa/obra acima do nome. No desktop, a posição acompanha a ponta correspondente e reserva espaço fora da copa; no celular, a lista fica abaixo do desenho. A copa tem menor abertura lateral e os galhos superiores mantêm a ponta lateral e ganham uma bifurcação voltada ao topo/centro.

A animação usa um único percurso raiz–tronco–galho por ciclo. Um brilho alongado, com halo e emissão na base, percorre um filamento já existente e se dissipa; os ciclos alternam empreendimentos antes de variar as pontas. O botão de pausa controla a emissão e a animação; movimento reduzido desativa o efeito. `tree-fibers.ts` não foi alterado: posições e tangentes das junções continuam herdadas do pai. Os 15 testes da árvore e dos percursos cobrem continuidade, raiz de origem, alternância e conservação da ponta lateral. Lint, TypeScript e build aprovados; composição estática renderizada para conferência visual.

Refinamento após revisão: removida a emissão circular da base. O pulso agora sobe simultaneamente por **todos** os filamentos existentes do tronco, como trechos de luz finos sobre as próprias linhas. Na junção exata do percurso escolhido, a animação passa a um único ponto curto e mais rápido no galho. As duas etapas compartilham o mesmo ciclo de 3,4 segundos; os traços centrais usam 0,5/0,55 unidades e halos discretos. Os testes verificam a presença de cada filamento de origem e a continuidade exata do ponto de saída. A geometria e o gerador dos filamentos continuam sem alterações nesta revisão.

Ritmo e dispersão vertical refinados: ciclo reduzido para 2,2 segundos; subida pelo tronco entre 620 e 759 ms, com atrasos independentes de até 179 ms entre filamentos. Cada linha recebe um único brilho alongado, revelado por máscara com gradiente nas duas pontas, em alturas ligeiramente diferentes. Não há pontilhado, halo lateral ou deslocamento horizontal do traço: a máscara se move verticalmente e apenas a própria linha fina acende. O ponto de saída no galho começa na transição, sem mudar sua trajetória. Pausa e movimento reduzido continuam respeitados.

Continuidade do brilho refinada: o percurso selecionado agora recebe uma única animação desde sua origem no tronco até a ponta, sem finalizar a primeira etapa e reaparecer como ponto no galho. A máscara de luz tem pontas suaves ao longo do comprimento real do filamento, acompanhando suas curvas. A cor começa neutra e muda para a cor da obra junto à bifurcação; o halo discreto diferencia a luz móvel do desenho sólido. Os outros filamentos mantêm a subida vertical dispersa, sem duplicar o brilho do percurso principal. Geometria e conexões não mudam.
