# Valor em aberto, valor direto na lista, alcance ao editar e opções dos Sonhos

**Valor em aberto.** Conta sem valor (`amount = 0`) aparece como "Valor em aberto", com fundo amarelo e aviso na lista. Não entra nos totais e não pode ser paga até o valor ser informado. Migração `20261209113000_allow_open_amount_entries.sql`.

**Lançar valor direto na lista.** Tocar no valor de uma conta pendente abre um campo ali mesmo (Enter ou OK salva, Esc cancela). Vale somente para aquela conta (`p_scope = 'single'`), sem pergunta. O botão Editar continua abrindo a edição completa.

**Alcance ao editar.** Ao salvar ou excluir uma conta de série (recorrente ou parcelada) que ainda tenha próximas a vencer, o app pergunta "Somente a deste mês" ou "Esta e todas as próximas". Sem próximas a vencer, não pergunta. Contas pagas nunca mudam.

**Sonhos.** Cada sonho ganhou quatro opções além de Guardar mais (migração `20261209130000_dream_plan_actions.sql`, funções atômicas):
- *Histórico*: reservas do sonho por mês (paga, pendente, atrasada) e o valor guardado a mais. Valores de Guardar mais não têm data individual.
- *Pular mês*: remove a reserva pendente do mês escolhido e divide o valor entre as demais reservas pendentes (do mês atual em diante), em centavos exatos. Se não sobrar nenhuma, o objetivo é estendido em um mês.
- *Editar planejamento*: altera nome, valor, valor guardado, meses e descrição; refaz somente as reservas pendentes do mês atual até o mês do objetivo. Reservas pagas não mudam. Meses pulados antes são recriados.
- *Excluir planejamento*: apaga o sonho e as reservas pendentes. Reservas já pagas ficam como contas pagas, sem vínculo com o sonho (o gatilho de proteção agora permite apenas desvincular `plan_id`).

Testes: `tests/open-amount.db.test.mjs`, `tests/plan-actions.db.test.mjs`, `tests/open-amount.browser.cjs`, `tests/plan-actions.browser.cjs`. Cache do app v60.
