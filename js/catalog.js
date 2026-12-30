/**
 * Catálogo local de ideas diversas y no estereotipadas.
 * REGLA ESTRICTA: NO inventa precios, stock, tiendas, imágenes ni enlaces de producto.
 * Cada idea lleva etiqueta "Idea" y consulta genérica para tiendas de México.
 */

import {
  SourceKind,
  PriceStatus,
  normalizeText,
  matchesAnyExclusion,
  resolveAgeRangeLocally
} from "./domain.js";

const CATEGORY_EMOJI = Object.freeze({
  "Café y té": "☕",
  "Cocina": "🍳",
  "Música": "🎧",
  "Lectura": "📚",
  "Tecnología": "🔋",
  "Deporte": "🏃",
  "Arte y dibujo": "🎨",
  "Plantas": "🪴",
  "Bienestar": "🌿",
  "Viajes": "🧳",
  "Juegos de mesa": "🎲",
  "Cine y series": "🎬",
  "Mascotas": "🐾",
  "Diseño y hogar": "🛋️",
  "General": "🎁"
});

export function categoryEmoji(category) {
  return CATEGORY_EMOJI[category] || "🎁";
}

function makeIdea(id, title, reason, category, searchQuery, tags) {
  return {
    id: `idea_${id}`,
    title,
    priceMxn: null,
    currency: "MXN",
    priceStatus: PriceStatus.NONE_IDEA,
    priceCheckedAtMillis: null,
    storeName: null,
    productUrl: null,
    imageUrl: null,
    imageCacheAllowed: false,
    licenseAllowsPersistence: true,
    reason,
    sourceKind: SourceKind.LOCAL_IDEA,
    sourceLabel: "Idea",
    searchQuery,
    tags,
    category
  };
}

export const ALL_LOCAL_IDEAS = Object.freeze([
  makeIdea("cafetera_prensa", "Prensa francesa de vidrio borosilicato", "Ideal para preparar café de grano recién molido sin complicarse en la mañana.", "Café y té", "prensa francesa vidrio borosilicato cafe", ["café", "té", "cocina", "mañana", "hogar", "cumpleaños", "intercambio"]),
  makeIdea("molino_manual_cafe", "Molino manual de café con muelas de acero", "Eleva el aroma del café en casa o en viajes sin necesidad de electricidad.", "Café y té", "molino manual cafe muelas acero", ["café", "cocina", "viajes", "cumpleaños", "aniversario"]),
  makeIdea("set_te_infusor", "Tetera con infusor de acero para hojas sueltas", "Un detalle relajante para disfrutar tisanas, matcha o té verde en calma.", "Café y té", "tetera con infusor acero inoxidable hojas sueltas", ["té", "café", "bienestar", "hogar", "agradecimiento"]),
  makeIdea("sarten_hierro_fundido", "Sartén de hierro fundido curado", "Dura toda la vida y sirve igual en estufa, horno o parrilla.", "Cocina", "sarten hierro fundido curado cocina", ["cocina", "hogar", "aniversario", "navidad"]),
  makeIdea("tabla_corte_madera", "Tabla de madera de parota o bambú para servir", "Práctica para cocinar diario y luce increíble en reuniones con amigos.", "Cocina", "tabla madera parota bambu cocina servir", ["cocina", "diseño", "hogar", "agradecimiento", "navidad"]),
  makeIdea("bascula_digital_cocina", "Báscula digital de precisión para cocina y café", "Útil para repostería, recetas exactas y métodos artesanales de café.", "Cocina", "bascula digital cocina precision gramos", ["cocina", "café", "tecnología", "intercambio"]),
  makeIdea("audifonos_diadema_bt", "Audífonos inalámbricos cómodos para concentrarse", "Perfectos para música, podcasts, estudio o trayectos diarios.", "Música", "audifonos inalambricos bluetooth diadema", ["música", "tecnología", "electrónicos", "viajes", "graduación"]),
  makeIdea("bocina_portatil_agua", "Bocina portátil resistente a salpicaduras", "Acompaña tardes en casa, cocina, picnic o salidas al aire libre.", "Música", "bocina portatil bluetooth resistente agua", ["música", "tecnología", "electrónicos", "viajes", "cumpleaños"]),
  makeIdea("soporte_vinilos_audifonos", "Soporte minimalista de madera para audífonos o vinilos", "Mantiene el escritorio ordenado con un toque cálido y funcional.", "Música", "soporte madera audifonos escritorio", ["música", "diseño", "hogar", "intercambio"]),
  makeIdea("lampara_lectura_clip", "Lámpara recargable de luz cálida para lectura nocturna", "Permite leer en cama o en viaje sin cansar la vista ni molestar a otros.", "Lectura", "lampara lectura luz calida recargable clip libro", ["lectura", "libros", "viajes", "intercambio", "agradecimiento"]),
  makeIdea("separador_metal_funda_libro", "Funda acolchada protectora para libros de bolsillo", "Cuida las portadas dentro de la mochila o bolsa en cada traslado.", "Lectura", "funda protectora tela acolchada libros", ["lectura", "libros", "viajes", "cumpleaños"]),
  makeIdea("diario_lectura_pluma", "Libreta punteada de papel grueso con bolígrafo metálico", "Versátil para notas de lectura, bocetos, planeación o diario personal.", "Lectura", "libreta punteada papel grueso 120g boligrafo", ["lectura", "arte", "graduación", "intercambio", "agradecimiento"]),
  makeIdea("bateria_portatil_compacta", "Batería portátil compacta con carga rápida USB-C", "Un salvavidas cotidiano que casi todo el mundo agradece tener a la mano.", "Tecnología", "power bank bateria portatil carga rapida usb c", ["tecnología", "electrónicos", "viajes", "graduación", "intercambio"]),
  makeIdea("organizador_cables_viaje", "Estuche organizador impermeable para cables y cargadores", "Adiós a los cables enredados en la mochila o maleta.", "Tecnología", "estuche organizador cables cargadores viaje", ["tecnología", "viajes", "intercambio", "agradecimiento"]),
  makeIdea("soporte_laptop_aluminio", "Soporte plegable de aluminio ergonómico para laptop", "Mejora la postura al estudiar o trabajar desde cualquier mesa.", "Tecnología", "soporte plegable aluminio laptop ergonomico", ["tecnología", "diseño", "graduación", "hogar"]),
  makeIdea("termo_acero_doble_pared", "Termo de acero inoxidable de doble pared", "Mantiene agua fría o bebida caliente durante horas en oficina, gym o calle.", "Deporte", "termo acero inoxidable doble pared agua cafe", ["deporte", "viajes", "café", "intercambio", "cumpleaños"]),
  makeIdea("tapete_yoga_estiramiento", "Tapete antideslizante para yoga o estiramientos en casa", "Fomenta pausas activas, movilidad y entrenamiento sin salir de casa.", "Deporte", "tapete yoga antideslizante ejercicio", ["deporte", "bienestar", "hogar", "cumpleaños"]),
  makeIdea("rodillo_masaje_muscular", "Rodillo de espuma para recuperación muscular", "Excelente para liberar tensión después de correr, entrenar o trabajar sentado.", "Deporte", "foam roller rodillo espuma masaje muscular", ["deporte", "bienestar", "salud", "navidad"]),
  makeIdea("acuarelas_viaje_pincel", "Estuche portátil de acuarelas con pincel recargable", "Invita a crear y desconectarse un rato en parques, cafés o casa.", "Arte y dibujo", "set acuarelas portatil viaje pincel agua", ["arte", "dibujo", "viajes", "cumpleaños", "intercambio"]),
  makeIdea("kit_arcilla_sin_horno", "Kit creativo de arcilla moldeable sin horno", "Una experiencia manual relajante para hacer piezas útiles y personalizadas.", "Arte y dibujo", "kit arcilla secado al aire manualidades principiantes", ["arte", "diseño", "hogar", "bienestar", "navidad"]),
  makeIdea("marcadores_punta_pincel", "Juego de plumones punta pincel para lettering o bocetos", "Coloridos, versátiles y divertidos para ilustrar, apuntar o hacer tarjetas.", "Arte y dibujo", "plumones punta pincel lettering dibujo", ["arte", "dibujo", "lectura", "graduación"]),
  makeIdea("maceta_autorriego", "Maceta minimalista con sistema de autorriego", "Mantiene plantas sanas incluso en semanas muy ocupadas.", "Plantas", "maceta autorriego moderna plantas interior", ["plantas", "hogar", "diseño", "agradecimiento"]),
  makeIdea("kit_herramientas_jardineria", "Kit compacto de herramientas y rociador para plantas de interior", "Todo lo necesario para cuidar suculentas, hierbas de cocina o macetas.", "Plantas", "kit herramientas plantas interior rociador vidrio", ["plantas", "cocina", "hogar", "cumpleaños"]),
  makeIdea("kit_huerto_hierbas", "Kit de siembra para hierbas aromáticas en cocina", "Combina el gusto por las plantas con albahaca, menta o cilantro fresco.", "Plantas", "kit cultivo hierbas aromaticas cocina maceta", ["plantas", "cocina", "bienestar", "intercambio"]),
  makeIdea("manta_tejida_ligera", "Manta tejida ligera de algodón para sillón o cama", "Un clásico acogedor que se usa todo el año para películas o lectura.", "Bienestar", "manta tejida algodon sillon cama", ["bienestar", "hogar", "cine", "lectura", "navidad", "aniversario"]),
  makeIdea("antifaz_seda_descanso", "Antifaz ergonómico suave para descansar mejor", "Bloquea la luz sin presionar los ojos, ideal en casa o vuelos largos.", "Bienestar", "antifaz dormir ergonomico suave viaje", ["bienestar", "viajes", "intercambio", "agradecimiento"]),
  makeIdea("difusor_aceites_ceramica", "Difusor ultrasónico de aroma con temporizador", "Crea un ambiente sereno para estudiar, meditar o cerrar el día.", "Bienestar", "difusor ultrasonico aromaterapia temporizador", ["bienestar", "hogar", "diseño", "aniversario"]),
  makeIdea("cubos_compresion_equipaje", "Set de cubos organizadores de compresión para maleta", "Ahorra espacio y mantiene todo separado en escapadas de fin de semana.", "Viajes", "cubos organizadores compresion maleta viaje", ["viajes", "diseño", "cumpleaños", "graduación"]),
  makeIdea("almohada_cuello_compacta", "Almohada cervical de espuma viscoelástica enrollable", "Comodidad real en carretera o avión sin estorbar en la mochila.", "Viajes", "almohada cuello viaje memory foam compacta", ["viajes", "bienestar", "intercambio"]),
  makeIdea("juego_mesa_estrategia", "Juego de mesa moderno de estrategia para 2 a 4 personas", "Regala horas de conversación, risas y noches memorables sin pantallas.", "Juegos de mesa", "juego de mesa estrategia moderno espanol", ["juegos de mesa", "amigos", "familia", "cumpleaños", "navidad"]),
  makeIdea("juego_cartas_rapido", "Juego de cartas ágil de bolsillo para reuniones", "Fácil de explicar en dos minutos y cabe en cualquier bolsa o mochila.", "Juegos de mesa", "juego de cartas fiesta rapido espanol", ["juegos de mesa", "viajes", "intercambio", "agradecimiento"]),
  makeIdea("rompecabezas_ilustrado", "Rompecabezas ilustrado de 1000 piezas de diseño", "Un reto relajante que después incluso puede enmarcarse.", "Juegos de mesa", "rompecabezas 1000 piezas ilustracion moderna", ["juegos de mesa", "arte", "bienestar", "navidad"]),
  makeIdea("proyector_estrellas_ambiente", "Lámpara de ambiente cálida regulable para noches de cine", "Transforma cualquier habitación en un rincón cómodo para maratones.", "Cine y series", "lampara ambiente calida regulable recamara sala", ["cine", "series", "hogar", "diseño", "aniversario"]),
  makeIdea("palomero_silicon_microondas", "Palomero plegable de silicón para preparar palomitas naturales", "Divertido, práctico y perfecto para noches de películas con ingredientes propios.", "Cine y series", "palomero silicon plegable microondas", ["cine", "series", "cocina", "intercambio"]),
  makeIdea("tapete_olfativo_mascota", "Tapete olfativo interactivo para entretener mascotas", "Estimula la mente de perros o gatos y encanta a quienes adoran a sus compañeros.", "Mascotas", "tapete olfativo interactivo perro gato", ["mascotas", "hogar", "cumpleaños", "agradecimiento"]),
  makeIdea("organizador_escritorio_bambu", "Organizador modular de escritorio en bambú o metal", "Combina estética limpia con orden diario para estudio o home office.", "Diseño y hogar", "organizador escritorio bambu metal moderno", ["diseño", "hogar", "graduación", "intercambio", "agradecimiento"])
]);

function ageRangePreferredCategories(ageRange) {
  const norm = normalizeText(ageRange);
  if (norm.includes("infancia")) return ["arte", "juego", "lectura"];
  if (norm.includes("adolescencia")) return ["musica", "arte", "juego", "tecnolog"];
  if (norm.includes("joven")) return ["cafe", "tecnolog", "viaje", "deporte", "musica"];
  if (norm.includes("adulto")) return ["cocina", "cafe", "hogar", "bienestar", "planta"];
  if (norm.includes("mayor")) return ["lectura", "bienestar", "planta", "cocina", "cafe"];
  return [];
}

/** PRNG determinista opcional (Mulberry32) para reproducibilidad en pruebas. */
export function createSeededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rng) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Intercala categorías para que Sorpréndeme siempre sea diverso. */
export function buildDiverseSelection(ideas, rng = Math.random) {
  const buckets = new Map();
  for (const idea of ideas) {
    if (!buckets.has(idea.category)) buckets.set(idea.category, []);
    buckets.get(idea.category).push(idea);
  }
  for (const [cat, list] of buckets.entries()) {
    buckets.set(cat, shuffle(list, rng));
  }
  const categories = shuffle([...buckets.keys()], rng);
  const result = [];
  let added = true;
  while (added) {
    added = false;
    for (const cat of categories) {
      const bucket = buckets.get(cat);
      if (bucket && bucket.length > 0) {
        result.push(bucket.shift());
        added = true;
      }
    }
  }
  return result;
}

/** Sugerencias deterministas a partir del perfil o modo Sorpréndeme. */
export function getLocalIdeaCandidates(profile = null, { surpriseMode = false, rng = Math.random } = {}) {
  const exclusions = surpriseMode ? [] : (profile?.exclusions || []);
  const filtered = ALL_LOCAL_IDEAS.filter((idea) => !matchesAnyExclusion(idea, exclusions));

  const interests = profile?.interests || [];
  const occasion = String(profile?.occasion || "").trim();
  const ageRange = resolveAgeRangeLocally(profile);

  if (surpriseMode || (interests.length === 0 && !occasion && !ageRange)) {
    return buildDiverseSelection(filtered, rng);
  }

  const interestKeys = interests.map((i) => normalizeText(i)).filter(Boolean);
  const occasionKey = normalizeText(occasion === "Sin motivo especial" ? "" : occasion);
  const preferredCats = ageRangePreferredCategories(ageRange);

  const scored = filtered.map((idea) => {
    const tagText = normalizeText([...idea.tags, idea.category, idea.title, idea.reason].join(" "));
    const catNorm = normalizeText(idea.category);
    let score = 0;

    for (const interest of interestKeys) {
      if (tagText.includes(interest)) score += 4;
      for (const word of interest.split(" ")) {
        if (word.length >= 4 && tagText.includes(word)) score += 1;
      }
    }
    if (occasionKey && tagText.includes(occasionKey)) score += 2;
    if (preferredCats.some((p) => catNorm.includes(p))) score += 2;

    return { idea, score };
  });

  const top = scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.idea);

  const rest = buildDiverseSelection(
    scored.filter((entry) => entry.score === 0).map((entry) => entry.idea),
    rng
  );

  return [...top, ...rest];
}
