// Pixel Office's panels as Quoterm elements: the HUD, the toolbars, the hint,
// the tooltip, the legend, the journal, the side panel (a bot, an employee,
// those without a desk, a place to pin, «Внешность», «Оформление»), the notice,
// the debug box and the pin banner. They look as the plugin's HTML overlays
// (editor/main.ts, editor/panel.ts) and read the state its own logic keeps
// (office.js `ui`); a click calls its `actions` with what the plugin's
// `data-*` attributes said.
import { div, canvas, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";

const FONT = "Menlo";
/** The plugin's panel width and the toolbar's offset while a panel is open. */
export const PANEL_W = 320;

/** A colour with the plugin's `ee` (panels) alpha. */
const alpha = (hex, a) => (/^#[0-9a-f]{6}$/i.test(hex) ? `${hex}${a}` : hex);

/** Stops a click on a panel from reaching the office under it. */
const stop = (_e, cx) => cx.stop_propagation?.();

/** The plugin's `.panel` box: position:fixed with its colours. */
function box(P, solid = false) {
  return div()
    .absolute()
    .bg(solid ? P.labelBack : alpha(P.labelBack, "ee"))
    .text_color(P.tagText)
    .border(1)
    .border_color("#ffffff22")
    .rounded(6)
    .font_family(FONT)
    .text_size(12);
}

/** A run of text pieces: `{ text, color, bold, opacity, agent }`; an agent gets its badge. */
function line(segments, P, badges) {
  return h_flex()
    .flex_wrap()
    .items_center()
    .children(
      segments.map((s) => {
        if (s.agent !== undefined) return agentLabel(s.agent, P, badges);
        // QUOTERM: a piece may shrink (and wrap) in a narrow panel; GPUI counts a text's least width as its whole line.
        let el = div().min_w(0).child(s.text);
        if (s.color) el = el.text_color(s.color);
        if (s.bold) el = el.font_weight(700);
        if (s.opacity !== undefined) el = el.opacity(s.opacity);
        return el;
      }),
    );
}

/** «claude, codex» with each agent's 9×9 badge (office/agents.json), as agentLabelHtml. */
function agentLabel(text, P, badges) {
  const names = String(text ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!names.length) return div().child(String(text ?? ""));
  const parts = [];
  names.forEach((n, i) => {
    if (i) parts.push(div().child(", "));
    if (badges.none(n)) parts.push(div().child(n));
    else parts.push(h_flex().items_center().gap(4).child(badges.icon(n)).child(n));
  });
  return h_flex().items_center().children(parts);
}

/** A button as the plugin's `buttonStyle`. */
function button(P, label, onClick, opts = {}) {
  let el = h_flex()
    .id(opts.id ?? `b-${label}`)
    .min_w(opts.minW ?? 28)
    .h(opts.h ?? 26)
    .px(opts.px ?? 6)
    .items_center()
    .justify_center()
    .rounded(4)
    .bg(opts.bg || P.tag)
    .text_color(opts.color || P.tagText)
    .cursor_pointer()
    .on_mouse_down("left", stop)
    .on_click((e, cx) => {
      stop(e, cx);
      onClick(cx);
    });
  if (opts.outline) el = el.border(2).border_color(P.working);
  if (opts.flex) el = el.flex_1();
  if (opts.full) el = el.w_full();
  if (opts.title) el = el.tooltip(opts.title);
  return el.child(label);
}

/** One of the plugin's toolbar buttons (main.ts `button()`), as its state says. */
function toolbarButton(P, b, i) {
  if (b.style.display === "none") return null;
  return button(P, b.textContent, () => b.click(), { id: `tb-${i}-${b.title.length}`, bg: b.style.background, color: b.style.color, title: b.title });
}

/** The same button's room, unseen and deaf: what a part under it in the left column leaves for it. */
function ghostButton(b) {
  if (b.style.display === "none") return null;
  return h_flex().min_w(28).h(26).px(6).child(b.textContent);
}

/** Agent badges' room without their pictures (a ghost HUD's). */
const NO_BADGES = { none: () => false, icon: () => div().size(14).flex_none() };

/** A section: the small capitals title and its body. */
function section(P, title, body, extra = null) {
  return v_flex()
    .mt(14)
    .child(
      h_flex()
        .gap(6)
        .items_center()
        .mb(6)
        .child(div().text_size(11).opacity(0.6).child(title.toUpperCase()))
        .when(Boolean(extra), (el) => el.child(extra)),
    )
    .child(body);
}

const muted = (text) => div().opacity(0.6).child(text);

// ---- the side panel's kinds (editor/panel.ts)

function head(P, title, subtitle, close, act = "close", avatar = null) {
  return h_flex()
    .items_start()
    .gap(8)
    // QUOTERM: a bot's picture (its avatar.png), as its card has it.
    .when(Boolean(avatar), (el) => el.child(image(avatar).id("bot-avatar").size(40).flex_none().rounded(6)))
    .child(v_flex().flex_1().child(div().text_size(16).font_weight(700).child(title)).child(subtitle))
    .child(button(P, "✕", () => close(act), { minW: 26, title: "Закрыть (Esc)" }));
}

function trainees(P, v) {
  if (v.kind === "none") return section(P, "Стажёры (субагенты)", muted(v.text));
  return section(
    P,
    "Стажёры (субагенты)",
    v_flex().children(
      v.list.map((t) =>
        h_flex()
          .gap(6)
          .items_baseline()
          .when(!t.live, (el) => el.opacity(0.6))
          .child(div().text_color(t.live ? P.working : P.done).child("●"))
          .child(div().flex_1().truncate().child(t.label))
          .child(div().child(t.state)),
      ),
    ),
  );
}

function place(P, v, act) {
  const how = v.pinned
    ? div().text_color(P.working).child("📌 закреплён овнером")
    : muted(v.kind === "bots" ? "авто: выбран случайно и держится, пока не закрепите" : "авто: первый свободный стол, держится");
  return section(
    P,
    "Место",
    v_flex()
      .child(div().child(v.title))
      .child(div().text_size(11).child(how))
      .when(v.pinnedElsewhere, (el) => el.child(div().text_size(11).text_color(P.waiting).child("закрепление не выполнено: место занято другим закреплением")))
      .child(
        h_flex()
          .gap(6)
          .mt(8)
          .child(button(P, "📌 Закрепить…", () => act("pin"), { flex: true }))
          .when(v.pinned || v.pinnedElsewhere, (el) => el.child(button(P, "Открепить", () => act("unpin"), { flex: true }))),
      )
      .when(Boolean(v.note), (el) => el.child(div().text_size(11).text_color(P.waiting).mt(4).child(v.note))),
  );
}

function botPanel(P, m, placeView, act, badges, avatar = null) {
  const chat =
    m.chat.kind === "loading"
      ? muted("читаю…")
      : m.chat.kind === "none"
        ? muted(m.chat.text)
        : v_flex()
            .child(div().font_weight(700).child(m.chat.title))
            .child(div().opacity(0.6).text_size(11).child(`${m.chat.ago ? `активность ${m.chat.ago} назад · ` : ""}открытых чатов у бота: ${m.chat.chats}`))
            .child(div().mt(6).px(8).py(6).bg("#00000033").rounded(4).child(m.chat.lastSaid));
  const interns =
    m.interns.kind === "none"
      ? muted(m.interns.text)
      : v_flex().children(
          m.interns.list.map((i) =>
            h_flex()
              .gap(6)
              .items_center()
              .when(!i.live, (el) => el.opacity(0.6))
              .child(div().text_color(i.color).child("●"))
              .child(div().flex_1().truncate().child(i.name))
              .child(div().opacity(0.6).child(agentLabel(i.agent, P, badges)))
              .child(div().child(i.state)),
          ),
        );
  const items =
    m.items.kind === "none"
      ? muted(m.items.text)
      : m.items.rows.length === 0
        ? muted("открытых items нет")
        : v_flex()
            .children(
              m.items.rows.map((r) =>
                h_flex()
                  .justify_between()
                  .when(r.highlight, (el) => el.text_color(P.needsYou).font_weight(700))
                  .child(div().child(`${r.highlight ? "⚑ " : ""}${r.label}`))
                  .child(div().child(String(r.count))),
              ),
            )
            .when(m.items.needsYouTitles.length > 0, (el) => el.child(v_flex().mt(6).children(m.items.needsYouTitles.map((t) => muted(`· ${t}`)))));
  return v_flex()
    .child(head(P, m.name, muted(m.role ? m.role : "роль: нет данных"), act, "close", avatar))
    .child(
      v_flex()
        .mt(10)
        .line_height(1.6)
        .child(h_flex().gap(4).child(div().text_color(m.status.color).child("●")).child(div().child(`${m.status.label}${m.status.since ? ` · ${m.status.since}` : ""}`)))
        .child(h_flex().gap(4).child(div().child("агент:")).child(agentLabel(m.agent, P, badges))),
    )
    .child(
      h_flex()
        .gap(6)
        .mt(10)
        .child(button(P, "Открыть терминал", () => act("open"), { flex: true }))
        .child(button(P, "Внешность", () => act("appearance"))),
    )
    .child(div().text_size(11).opacity(0.6).mt(4).child("Открывает терминал бота в Quoterm."))
    .child(place(P, placeView, act))
    .child(section(P, "Текущий чат", chat, button(P, "↻", () => act("chat"), { minW: 0, h: 18, px: 6, title: "Перечитать" })))
    .child(section(P, "Сотрудники (воркеры)", interns))
    .child(trainees(P, m.trainees))
    .child(section(P, "Items", items))
    .child(
      div()
        .mt(14)
        .text_size(11)
        .opacity(0.6)
        .child(`${m.readAgo ? `сотрудники и items прочитаны ${m.readAgo} назад` : "сотрудники и items ещё не прочитаны"}${m.readError ? ` · CLI: ${m.readError}` : ""}`),
    );
}

function workerPanel(P, w, placeView, act, badges) {
  return v_flex()
    .child(head(P, w.name, muted("сотрудник (воркер бота)"), act))
    .child(
      v_flex()
        .mt(10)
        .line_height(1.7)
        .child(
          h_flex()
            .gap(4)
            .items_center()
            .child(div().child("родитель:"))
            .child(
              button(P, w.parentName, () => act("parent", { key: w.parentKey }), { h: 22, px: 8 }),
            ),
        )
        .child(h_flex().gap(4).child(div().child("агент:")).child(agentLabel(w.agent, P, badges)))
        .child(h_flex().gap(4).child(div().text_color(w.color).child("●")).child(div().child(`${w.state}${w.since ? ` · ${w.since}` : ""}`)))
        .when(!w.seated, (el) => el.child(muted("без стола: в «Командах и отделах» не хватило мест"))),
    )
    .child(
      h_flex()
        .gap(6)
        .mt(10)
        .child(button(P, "Открыть терминал", () => act("openWorker", { id: w.id }), { flex: true }))
        .child(button(P, "Внешность", () => act("appearance"))),
    )
    .child(div().text_size(11).opacity(0.6).mt(4).child("Открывает терминал сотрудника."))
    .when(Boolean(w.trainees), (el) => el.child(trainees(P, w.trainees)))
    .child(place(P, placeView, act));
}

function overflowPanel(P, list, act) {
  return v_flex()
    .child(h_flex().items_center().gap(8).child(div().flex_1().font_weight(700).child(`Без стола: ${list.length}`)).child(button(P, "✕", () => act("close"), { minW: 26 })))
    .child(div().opacity(0.6).my(6).child("В «Командах и отделах» не хватило столов этим сотрудникам."))
    .children(
      list.map((w) =>
        h_flex()
          .gap(6)
          .items_center()
          .py(3)
          .child(div().size(8).bg(w.parentColor))
          .child(button(P, w.name, () => act("pick", { key: `w:${w.id}` }), { flex: true, id: `pick-${w.id}` }))
          .child(div().text_color(w.color).child("●")),
      ),
    );
}

function pinPicker(P, v, act) {
  return v_flex()
    .child(h_flex().items_center().gap(8).child(div().flex_1().font_weight(700).child(`📌 Закрепить: ${v.name}`)).child(button(P, "✕", () => act("pinCancel"), { minW: 26, title: "Отмена (Esc)" })))
    .child(
      div()
        .opacity(0.6)
        .my(6)
        .text_size(11)
        .child(
          v.who === "bots"
            ? "Выберите кабинет здесь или кликните по нему на карте. В кабинете один бот: если он занят, предложу поменяться местами."
            : "Выберите стол в «Командах и отделах» здесь или кликните по нему на карте.",
        ),
    )
    .children(
      v.choices.length
        ? v.choices.map((c) =>
            h_flex()
              .id(`pin-${c.desk}`)
              .w_full()
              .min_h(28)
              .px(8)
              .py(4)
              .mt(4)
              .rounded(4)
              .bg(P.tag)
              .justify_between()
              .gap(8)
              .cursor_pointer()
              .on_mouse_down("left", stop)
              .on_click((e, cx) => {
                stop(e, cx);
                act("pinTo", { desk: c.desk });
              })
              .child(div().child(c.title))
              .child(
                c.mine
                  ? div().text_color(P.done).child("сейчас здесь")
                  : c.occupant
                    ? div().text_color(P.waiting).child(`занят: ${c.occupant}${c.occupantPinned ? " 📌" : ""}`)
                    : div().text_color(P.working).child("свободен"),
              ),
          )
        : [muted("мест нет")],
    )
    .child(div().mt(10).child(button(P, "Отмена", () => act("pinCancel"), { full: true })));
}

function pinConfirm(P, v, act) {
  return v_flex()
    .child(div().font_weight(700).child(`${v.place} занят`))
    .child(div().mt(8).child(`Там сидит ${v.occupant}${v.occupantPinned ? " (закреплён)" : ""}.`))
    .child(
      div()
        .mt(6)
        .child(`Поменяться местами? ${v.name} займёт ${v.place}, а ${v.occupant} ${v.from ? `пересядет в ${v.from} и будет закреплён там.` : "вернётся к авто-рассадке."}`),
    )
    .child(
      h_flex()
        .gap(6)
        .mt(12)
        .child(button(P, "Поменяться местами", () => act("pinSwap"), { flex: true, bg: P.working, color: P.ink }))
        .child(button(P, "Назад к списку", () => act("pinBack"), { flex: true })),
    )
    .child(div().mt(6).child(button(P, "Отмена", () => act("pinCancel"), { full: true })));
}

/** A canvas of the plugin's previews (lib/shim.js `preview`), shown `k` times its art size. */
function preview(previews, key, k) {
  const p = previews.get(key);
  if (!p) return div();
  return div()
    .w(p.w * k)
    .h(p.h * k)
    .relative()
    .child(canvas(p.screen).size_full().on_size_change(() => showPreview(p)));
}

function appearance(P, v, act, previews, plate) {
  const chip = (c) =>
    button(P, c.label, () => act("set", { field: c.field, value: c.value }), { minW: 0, px: 8, outline: c.selected, id: `set-${c.field}-${c.value}` });
  const swatch = (c) =>
    div()
      .id(`sw-${c.field}-${c.value}`)
      .size(22)
      .rounded(4)
      .border(2)
      .border_color(c.selected ? P.tagText : "#00000055")
      .bg(c.color)
      .cursor_pointer()
      .tooltip(c.title)
      .on_mouse_down("left", stop)
      .on_click((e, cx) => {
        stop(e, cx);
        act("set", { field: c.field, value: c.value });
      });
  const wrap = (list) => h_flex().flex_wrap().gap(4).children(list);
  return v_flex()
    .child(h_flex().items_center().gap(8).child(button(P, "←", () => act("back"), { title: "Назад к панели" })).child(div().flex_1().font_weight(700).child(`Внешность: ${v.name}`)))
    .child(h_flex().justify_center().my(12).child(div().bg("#00000033").rounded(6).child(preview(previews, `look:${v.key}`, 2))))
    .when(Boolean(v.characters), (el) =>
      el.child(
        section(
          P,
          "Персонаж",
          v_flex()
            .child(wrap([chip(v.characters.human)]))
            .children(v.characters.groups.flatMap((g) => [div().mt(6).text_size(11).opacity(0.6).child(g.group), wrap(g.list.map(chip)).mt(2)]))
            .when(v.characters.missing, (e2) => e2.child(div().mt(6).text_size(11).text_color(P.waiting).child("Пакет с этим персонажем не найден: сейчас рисуется человек."))),
        ),
      ),
    )
    .when(Boolean(v.coats), (el) => el.child(section(P, "Окрас", wrap([...v.coats.list.map(swatch), div().ml(6).opacity(0.6).child(v.coats.current)]).items_center())))
    .when(Boolean(v.hairStyle), (el) => el.child(section(P, "Причёска", wrap(v.hairStyle.map(chip)))))
    .when(Boolean(v.hair), (el) => el.child(section(P, "Цвет волос", wrap(v.hair.map(swatch)))))
    .when(Boolean(v.skin), (el) => el.child(section(P, v.skin.label, wrap(v.skin.list.map(swatch)))))
    .when(Boolean(v.outfit), (el) => el.child(section(P, "Одежда", wrap(v.outfit.map(swatch)))))
    .child(section(P, "Аксессуар", wrap(v.accessory.map(chip))))
    .when(Boolean(v.plate && plate), (el) =>
      el.child(section(P, `Табличка на столе (до ${v.plate.max} символов)`, div().h(28).w_full().rounded(4).border(1).border_color("#ffffff33").bg("#00000044").child(Input.new(plate).size_full()))),
    )
    .child(h_flex().gap(6).mt(14).child(button(P, "Сбросить", () => act("reset"), { flex: true })))
    .child(
      div()
        .mt(8)
        .text_size(11)
        .when(v.saved === false, (el) => el.text_color(P.waiting).child("Хранилище недоступно: изменения видны до перезапуска."))
        .when(v.saved !== false, (el) =>
          el.opacity(0.6).child(`Цвета — из палитры офиса, персонажи — из пакетов скинов (office/skins).${v.worker ? " Стажёры сотрудника — в том же образе." : ""} Хранится в Quoterm, меняется сразу.`),
        ),
    );
}

const tile = (P, selected, id, onClick, children) =>
  v_flex()
    .id(id)
    .p(4)
    .rounded(4)
    .bg(P.tag)
    .items_center()
    .cursor_pointer()
    .when(selected, (el) => el.border(2).border_color(P.working))
    .on_mouse_down("left", stop)
    .on_click((e, cx) => {
      stop(e, cx);
      onClick();
    })
    .children(children);

const grid3 = (items) => {
  const rows = [];
  for (let i = 0; i < items.length; i += 3) rows.push(h_flex().gap(6).children(items.slice(i, i + 3).map((t) => t.flex_1().min_w(0))));
  return v_flex().gap(6).children(rows);
};

function decorPanel(P, v, act, previews) {
  const sections = v.sections.map((sec) =>
    section(
      P,
      sec.label,
      grid3([
        tile(P, sec.isDefault, `reset-${sec.part}`, () => act("decorReset", { part: sec.part }), [div().h(48).flex().items_center().opacity(0.7).child("как было"), div().text_size(10).child("по умолчанию")]),
        ...sec.options.map((o) =>
          tile(P, o.selected, `pick-${sec.part}-${o.id}`, () => act("decorPick", { part: sec.part, variant: o.id }), [
            preview(previews, `variant:${o.id}`, 1),
            div().text_size(10).truncate().child(o.name),
            div().text_size(9).opacity(0.6).child(o.pack),
          ]),
        ),
      ]),
    ),
  );
  return v_flex()
    .child(head(P, `🎨 ${v.title}`, muted(v.subtitle), act, "decorClose"))
    .children(sections)
    .when(Boolean(v.light), (el) =>
      el.child(
        div().mt(12).child(
          button(P, v.light.on ? "💡 Свет ночью: горит — выключить" : "🌑 Свет выключен — включить", () => act("decorLight"), {
            full: true,
            bg: v.light.on ? P.working : undefined,
            color: v.light.on ? P.ink : undefined,
          }),
        ),
      ),
    )
    .when(Boolean(v.all), (el) => el.child(div().mt(12).child(button(P, `Так же для всех: ${v.all.label} (${v.all.count})`, () => act("decorAll"), { full: true }))))
    .child(div().text_size(11).opacity(0.6).mt(10).child("Меняется сразу и хранится в Quoterm. Варианты — из пакетов office/skins/*.json."))
    .when(Boolean(v.note), (el) => el.child(div().text_size(11).text_color(P.waiting).mt(4).child(v.note)));
}

function animalPanel(P, v, act, previews) {
  return v_flex()
    .child(head(P, `🐾 ${v.name}`, muted(`${v.species} · ${v.on ? "в офисе" : "выключен"}`), act, "decorClose"))
    .child(div().mt(10).child(button(P, v.on ? "Выключить" : "Включить", () => act("animalToggle", { id: v.id }), { full: true })))
    .child(
      section(
        P,
        "Окрас",
        grid3(v.coats.map((c) => tile(P, c.selected, `coat-${c.id}`, () => act("animalCoat", { id: v.id, coat: c.id }), [preview(previews, `animal:${v.id}:${c.id}`, 1), div().text_size(10).child(c.name)]))),
      ),
    )
    .child(div().text_size(11).opacity(0.6).mt(10).child("Животные — только анимация, данные из office/animals/*.json. Выбор хранится в Quoterm."));
}

function decorHint(P, animals, act) {
  return v_flex()
    .child(h_flex().items_center().gap(8).child(div().flex_1().text_size(15).font_weight(700).child("🎨 Оформление")).child(button(P, "✕", () => act("decorClose"), { minW: 26, title: "Выйти (Esc)" })))
    .child(
      v_flex()
        .mt(10)
        .line_height(1.6)
        .child(div().child("Кликните по комнате — поменять пол и стены."))
        .child(div().child("По предмету — его вид (ковёр, стойка, диван, стол, кресло, аквариум, растение…)."))
        .child(div().child("По лампе, свечам, гирлянде, вывеске — вид и свет ночью: горит или выключен."))
        .child(div().child("По человечку — его внешность. По животному — включить, выключить, окрас.")),
    )
    .when(animals.length > 0, (el) =>
      el.child(
        section(
          P,
          "Животные",
          v_flex().children(
            animals.map((r) =>
              h_flex()
                .gap(6)
                .items_center()
                .py(2)
                .child(button(P, `${r.name} · ${r.species}`, () => act("animalPick", { id: r.id }), { flex: true, id: `an-${r.id}` }))
                .child(button(P, r.on ? "вкл" : "выкл", () => act("animalToggle", { id: r.id }), { id: `ant-${r.id}` })),
            ),
          ),
        ),
      ),
    )
    .child(div().text_size(11).opacity(0.6).mt(10).child("Esc — выйти из оформления."));
}

/** The side panel's content for `ui.panel`. */
function sidePanel(o, P, previews, plate, badges, avatarOf) {
  const v = o.ui.panel;
  const act = (action, data = {}) => void o.panelClick(action, data);
  switch (v?.kind) {
    case "bot":
      return botPanel(P, v.model, v.place, act, badges, avatarOf?.(v.key) ?? null);
    case "worker":
      return workerPanel(P, v.worker, v.place, act, badges);
    case "overflow":
      return overflowPanel(P, v.list, act);
    case "pinPicker":
      return pinPicker(P, v, act);
    case "pinConfirm":
      return pinConfirm(P, v, act);
    case "appearance":
      return appearance(P, v, act, previews, plate);
    case "decor":
      return decorPanel(P, v, act, previews);
    case "animal":
      return animalPanel(P, v, act, previews);
    case "decorHint":
      return decorHint(P, v.animals, act);
    default:
      return null;
  }
}

/** The legend's lines (the plugin's legendBox). */
function legendBody(ui) {
  return [
    ...ui.legend.types.map((t) => h_flex().items_center().child(div().size(10).mr(6).bg(t.color)).child(`${t.name} (${t.type})`)),
    div().mt(6).child("✉ конверт летит от отправителя к адресату, цвет — тип письма."),
    div().child("┄ пунктир — письмо в пути: от отправителя к адресату, пока конверт летит и адресат читает; потом гаснет. Не больше 10 линий сразу, сверх того — число на конверте."),
    div().child("━ сплошная — сотрудник и его бот (при наведении или выборе сотрудника)."),
    div().child("Маленькие фигурки у стола сотрудника или бота — его стажёры (агенты, которых запустил сотрудник): пока работают."),
    div().mt(6).child("Кабинет CEO = овнер. Письма от овнера летят от стола CEO; кресло пустое."),
    div().child("Вход = внешний или неизвестный адрес (правый конец коридора, со знаком «?»)."),
    div().child("Служебные уведомления почты — только строкой в журнале, без линии."),
    div().mt(6).opacity(0.7).child("Наведите на конверт или линию — подсказка «кто → кому · тип»."),
  ];
}

/** The journal's lines (the plugin's journalBox): a click takes the camera to the sender. */
function journalBody(o, P) {
  const j = o.ui.journal;
  return [
    div().text_size(11).opacity(0.6).mb(6).child("Последние 50 писем: только кто, кому и когда, без текста. Клик ведёт камеру к отправителю."),
    ...(j.error ? [div().text_color(P.waiting).child(`почта: ${j.error}`)] : []),
    ...(j.rows.length
      ? j.rows.map((r) =>
          v_flex()
            .id(`j-${r.id}`)
            .py(4)
            .border_b(1)
            .border_color("#ffffff14")
            .cursor_pointer()
            .on_click((e, cx) => {
              stop(e, cx);
              o.journalClick(r.id);
            })
            .child(h_flex().flex_wrap().child(div().opacity(0.6).child(r.time)).child(div().child(` · ${r.from} → ${r.to} · `)).child(div().text_color(r.color).child(r.type)))
            .when(Boolean(r.subject), (el) => el.child(div().opacity(0.75).child(r.subject))),
        )
      : [muted("сообщений нет")]),
  ];
}

/** The plugin's panels in its page's order (editor/main.ts appends them so): a later one draws over an earlier one. */
export const ORDER = ["hud", "controls", "hint", "tooltip", "notice", "debug", "panel", "journal", "top", "legend", "pinBanner"];

/**
 * Every overlay over the office's canvas, in the plugin's order.
 * `o`: what `startOffice` returned. `previews`: the shim's preview canvases.
 * `plate`: the InputState of «Табличка» (the mod keeps it). `badges`: agent badges.
 */
export function overlays(o, { previews, plate, badges, avatarOf = null, reserve = 0, split = false, mark = (_name, el) => el }) {
  const P = o.palette;
  const ui = o.ui;
  // QUOTERM: `split`: the right tab is this office's control panel
  // (controlPanel below): the controls, the buttons, the side panel, the
  // journal and the legend are there, so the map here has only the HUD, the
  // hint, the tooltip, the notice, the debug box and the pin banner.
  const panelOpen = Boolean(ui.panel) && !split;
  // Each panel by name; they go out in the plugin's page order (later on top).
  const at = {};
  // QUOTERM: the left column. The plugin puts its buttons 52 px under the HUD's
  // top, the journal and the legend at fixed tops, which holds for a two-line
  // HUD in a wide page; a HUD that wraps (a narrow panel) or has more lines
  // runs under them. Here they follow the HUD's real height: each part's
  // column holds the parts above it unseen (their room, not their pixels or
  // clicks), so each still goes out at its own place in the plugin's order.
  // `reserve`: px kept free at the right of the HUD and the buttons (the
  // mod's tools in the top right corner).
  /** The column's width less `reserve`: the HUD and the buttons wrap in it. */
  const lane = (el) => v_flex().w_full().flex_none().pr(reserve).items_start().child(el);
  const hud = (ghost) =>
    lane(
      (ghost ? (el) => el.opacity(0) : (el) => mark("hud", el))(
        box(P).relative().max_w("100%").px(10).py(6).line_height(1.5).children(ui.hud.rows.map((r) => line(r, P, ghost ? NO_BADGES : badges))),
      ),
    );
  const topRow = (ghost) =>
    lane(
      (ghost ? (el) => el.opacity(0) : (el) => mark("top", el))(
        h_flex()
          .max_w("100%")
          .flex_wrap()
          .mt(2)
          .gap(4)
          .font_family(FONT)
          .text_size(12)
          .children(ui.top.items.map((b, i) => (ghost ? ghostButton(b) : toolbarButton(P, b, i))).filter(Boolean)),
      ),
    );
  const hasHud = ui.hud.rows.length > 0;
  const hasTop = !split && ui.top.items.some((b) => b.style.display !== "none");
  /** A part of the left column at its place, under the parts before it. */
  const column = (above, part) => v_flex().absolute().top(10).left(10).right(10).items_start().children([...above, part]);
  const ghosts = (withTop) => [...(hasHud ? [hud(true)] : []), ...(withTop && hasTop ? [topRow(true)] : [])];
  if (hasHud) at.hud = column([], hud(false));
  if (hasTop) at.top = column(ghosts(false), topRow(false));
  // The zoom label sits between «−» and «+», as the plugin's.
  const controlsBox = (ghost) => {
    const items = [];
    ui.controls.items.forEach((b, i) => {
      const el = ghost ? ghostButton(b) : toolbarButton(P, b, i + 100);
      if (el) items.push(el);
      if (b.textContent === "−") items.push(div().min_w(34).text_center().opacity(0.8).child(ui.zoom));
    });
    // The shown one may shrink, so its row wraps; the hint's unseen copy keeps its whole width.
    return box(P)
      .relative()
      .p(4)
      .when(ghost, (el) => el.flex_none().opacity(0))
      .when(!ghost, (el) => el.flex_shrink(1).min_w(0))
      .child(h_flex().flex_wrap().justify_end().gap(4).items_center().children(items));
  };
  // QUOTERM: the bottom row. A page narrower than the controls (the right
  // panel) wraps them instead of cutting them off; the hint (bottom left,
  // shown from 1150 px) is cut short before the controls' room instead of
  // running under them.
  const bottomRow = () => h_flex().absolute().left(10).right(panelOpen ? 362 : 10).bottom(10).items_end().justify_end();
  if (ui.hint.shown && !panelOpen) {
    at.hint = bottomRow()
      .justify_between()
      .gap(8)
      .child(box(P).relative().flex_shrink(1).min_w(0).px(8).py(4).opacity(0.75).child(div().truncate().child(ui.hint.text)))
      .when(!split, (el) => el.child(controlsBox(true)));
  }
  if (!split) at.controls = bottomRow().child(controlsBox(false));
  if (ui.legend && !split) {
    // The plugin's top 118: 30 px under its buttons' bottom.
    at.legend = column(ghosts(true), mark("legend",
      box(P, true)
        .relative()
        .flex_none()
        .mt(hasTop ? 30 : 0)
        .id("legend")
        .w(330)
        .max_w("100%")
        .px(12)
        .py(10)
        .rounded(8)
        .text_size(11)
        .line_height(1.5)
        .on_mouse_down("left", stop)
        .child(h_flex().flex_wrap().justify_between().gap(8).child(div().font_weight(700).child("Легенда")).child(div().opacity(0.6).child("клик по «Легенда» — свернуть")))
        .children(legendBody(ui))
    ));
  }
  if (ui.journal && !split) {
    // The plugin's top 84, bottom 52: just under its buttons, down to above the controls.
    at.journal = column(ghosts(true), mark("journal",
      box(P, true).relative().flex_1().min_h(0).mt(4).id("journal").w(380).max_w("100%").rounded(8).on_mouse_down("left", stop).child(
        // overflow_y_scrollbar() on the placed box itself takes it out of its place (under the canvas): a column inside scrolls.
        v_flex().id("journal-scroll").size_full().overflow_y_scrollbar()
        .px(12)
        .py(10)
        .line_height(1.45)
        .child(h_flex().justify_between().items_center().mb(6).child(div().font_weight(700).child("Журнал офиса")).child(button(P, "✕", () => o.journalClick("close"))))
        .children(journalBody(o, P)),
      )
    )).bottom(52);
  }
  const side = split ? null : sidePanel(o, P, previews, plate, badges, avatarOf);
  if (side) {
    at.panel = (
      box(P, true).id("side-panel").top(10).right(10).bottom(10).w(PANEL_W).rounded(8).on_mouse_down("left", stop).on_scroll_wheel(stop).child(
        v_flex().id("side-panel-scroll").size_full().overflow_y_scrollbar()
        .px(14)
        .py(12)
        .line_height(1.45)
        .child(side))
    );
  }
  if (ui.pinBanner) at.pinBanner = (h_flex().absolute().top(10).left(0).right(0).justify_center().child(box(P).relative().px(12).py(6).text_color(P.working).child(ui.pinBanner)));
  if (ui.debug) at.debug = (box(P).top(10).right(10).px(9).py(6).max_w(600).text_color(P.working).children(ui.debug.split("\n").map((l) => div().whitespace_nowrap().child(l))));
  if (ui.tooltip) at.tooltip = (box(P).left(ui.tooltip.x).top(ui.tooltip.y).px(9).py(6).line_height(1.5).max_w(320).children(ui.tooltip.lines.map((r) => line(r, P, badges))));
  if (ui.notice) {
    at.notice = (
      h_flex()
        .absolute()
        .size_full()
        .items_center()
        .justify_center()
        .child(box(P).relative().px(16).py(12).max_w(560).children(ui.notice.split("\n").map((l) => div().child(l || " "))))
    );
  }
  // The plugin's page: hud, controls, hint, tooltip, notice, debugBox, panelBox, journalBox, topButtons, legendBox, pinBanner.
  return ORDER.map((k) => at[k]).filter(Boolean);
}

/**
 * QUOTERM: the right tab while the office is open in the app's center: one
 * office, two places. The map is only in the center; here, one under
 * another, its controls (Тема, Жизнь, Оформление, Следить, −, zoom, +, Весь
 * офис), «Без стола», the page of the person chosen on the map (the plugin's
 * side panel: a bot, an employee, those without a desk, a look, decor), and
 * the journal and the legend as sections that fold. Everything reads and
 * calls the center's office `o`: one state, one renderer.
 * `close`: closes the office in the center (the right tab is the small office again).
 */
export function controlPanel(o, { previews, plate, badges, avatarOf = null, close = null, mark = (_name, el) => el }) {
  const P = o.palette;
  const ui = o.ui;
  const controls = [];
  ui.controls.items.forEach((b, i) => {
    const el = toolbarButton(P, b, i + 100);
    if (el) controls.push(el);
    if (b.textContent === "−") controls.push(div().min_w(34).text_center().opacity(0.8).child(ui.zoom));
  });
  const shown = (b) => b.style.display !== "none";
  const journalButton = ui.top.items.find((b) => b.textContent.startsWith("Журнал"));
  const legendButton = ui.top.items.find((b) => b.textContent.startsWith("Легенда"));
  const others = ui.top.items.map((b, i) => (b === journalButton || b === legendButton ? null : toolbarButton(P, b, i))).filter(Boolean);
  /** A section that folds: its title row (the plugin's button) and, open, its body. */
  const fold = (id, b, open, toggle, body) =>
    v_flex()
      .id(id)
      .mt(12)
      .child(
        h_flex()
          .id(`${id}-head`)
          .gap(6)
          .items_center()
          .cursor_pointer()
          .on_mouse_down("left", stop)
          .on_click((e, cx) => {
            stop(e, cx);
            toggle();
          })
          .when(Boolean(b?.title), (el) => el.tooltip(b.title))
          .child(div().w(10).child(open ? "▾" : "▸"))
          .child(div().font_weight(700).child(b ? b.textContent : id)),
      )
      .when(open, (el) => el.child(v_flex().mt(6).pl(16).children(body())));
  const side = sidePanel(o, P, previews, plate, badges, avatarOf);
  return v_flex()
    .id("office-control")
    .size_full()
    .bg(P.labelBack)
    .text_color(P.tagText)
    .font_family(FONT)
    .text_size(12)
    .on_mouse_down("left", stop)
    .child(
      v_flex().id("office-control-scroll").size_full().overflow_y_scrollbar().px(12).py(10).line_height(1.45)
        .child(
          h_flex()
            .items_center()
            .gap(8)
            .child(v_flex().flex_1().child(div().text_size(14).font_weight(700).child("Офис")).child(div().opacity(0.6).child("карта — в центре")))
            .when(Boolean(close), (el) => el.child(button(P, "✕", () => close(), { id: "office-control-close", minW: 26, title: "Закрыть офис в центре (Esc)" }))),
        )
        .child(mark("controls", h_flex().id("office-control-tools").mt(10).flex_wrap().gap(4).items_center().children(controls)))
        .when(others.length > 0, (el) => el.child(h_flex().mt(6).flex_wrap().gap(4).children(others)))
        .when(Boolean(side), (el) =>
          el.child(mark("panel", v_flex().id("side-panel").mt(12).px(12).py(10).rounded(8).border(1).border_color("#ffffff22").bg(P.labelBack).child(side))),
        )
        .when(Boolean(journalButton && shown(journalButton)), (el) => el.child(mark("journal", fold("journal", journalButton, Boolean(ui.journal), () => o.toggleJournal(), () => journalBody(o, P)))))
        .when(Boolean(legendButton && shown(legendButton)), (el) => el.child(mark("legend", fold("legend", legendButton, Boolean(ui.legend), () => o.toggleLegend(), () => legendBody(ui).map((x) => x.text_size(11)))))),
    );
}

/** Paints a preview's art onto its shown canvas, as big and sharp. */
function showPreview(p) {
  const s = p.screen;
  if (!s.width || !s.height) return;
  const c = s.getContext("2d");
  c.clearRect(0, 0, s.width, s.height);
  c.imageSmoothingEnabled = false;
  c.drawImage(p.art, 0, 0, s.width, s.height);
}

/** Paints every preview again (the plugin painted their art anew). */
export function showPreviews(previews) {
  for (const p of previews.values()) showPreview(p);
}

/** Agent badges (office/agents.json): one small canvas per agent, painted once. */
export function makeBadges(iconFor, noAgent, Canvas) {
  const shown = new Map();
  const paint = (icon, screen) => {
    const k = screen.width / 9;
    if (!k) return;
    const c = screen.getContext("2d");
    c.clearRect(0, 0, screen.width, screen.height);
    icon.rows.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        const color = icon.legend[ch];
        if (!color) return;
        c.fillStyle = color;
        c.fillRect(Math.round(x * k), Math.round(y * k), Math.round((x + 1) * k) - Math.round(x * k), Math.round((y + 1) * k) - Math.round(y * k));
      }),
    );
  };
  return {
    none: (name) => noAgent.has(String(name).toLowerCase()),
    icon(name) {
      const icon = iconFor(name);
      let s = shown.get(icon.id);
      if (!s) {
        s = Canvas.screen();
        shown.set(icon.id, s);
      }
      return div().size(14).flex_none().relative().child(canvas(s).size_full().on_size_change(() => paint(icon, s)));
    },
    release() {
      for (const s of shown.values()) s.release();
      shown.clear();
    },
  };
}
