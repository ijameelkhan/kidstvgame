/* RunPlay prototype: lesson content and small UI lists.
   Classic script: defines the global RunPlayContent; also loads in Node. */
var RunPlayContent = (function () {
  'use strict';

  var LESSONS = [
    { id: 'numbers', title: { en: 'Numbers', es: 'Números' }, icon: '🔢' },
    { id: 'letters', title: { en: 'Letters', es: 'Letras' }, icon: '🔤' },
    { id: 'animals', title: { en: 'Animals', es: 'Animales' }, icon: '🐾' },
    { id: 'shapes', title: { en: 'Shapes', es: 'Figuras' }, icon: '🔷' },
    { id: 'colors', title: { en: 'Colors', es: 'Colores' }, icon: '🎨' },
    { id: 'fruits', title: { en: 'Fruits & veggies', es: 'Frutas y verduras' }, icon: '🍎' },
    { id: 'vehicles', title: { en: 'Vehicles', es: 'Vehículos' }, icon: '🚗' },
    { id: 'places', title: { en: 'Place words', es: 'Palabras del lugar' }, icon: '📍' }   // asks from PLACE_WORDS[run env]
  ];

  var ENVS = [
    { id: 'school', title: { en: 'School', es: 'Escuela' }, runTitle: 'School Run' },
    { id: 'playground', title: { en: 'Playground', es: 'Parque' }, runTitle: 'Playground Run' },
    { id: 'house', title: { en: 'House', es: 'Casa' }, runTitle: 'House Run' },
    { id: 'space', title: { en: 'Space station', es: 'Estación espacial' }, runTitle: 'Space Run' },
    { id: 'jungle', title: { en: 'Dinosaur jungle', es: 'Selva de dinosaurios' }, runTitle: 'Dino Run' },
    { id: 'sea', title: { en: 'Under the sea', es: 'Bajo el mar' }, runTitle: 'Sea Run' },
    { id: 'candy', title: { en: 'Candy land', es: 'Tierra de dulces' }, runTitle: 'Candy Run' },
    { id: 'castle', title: { en: 'Castle', es: 'Castillo' }, runTitle: 'Castle Run' },
    { id: 'snow', title: { en: 'Snow world', es: 'Mundo de nieve' }, runTitle: 'Snow Run' },
    { id: 'pirate', title: { en: 'Pirate beach', es: 'Playa pirata' }, runTitle: 'Pirate Run' },
    { id: 'spooky', title: { en: 'Spooky night', es: 'Noche de sustos' }, runTitle: 'Spooky Run' }
  ];

  var LEVELS = [
    { id: 1, title: { en: 'Easy', es: 'Fácil' } },
    { id: 2, title: { en: 'Medium', es: 'Medio' } },
    { id: 3, title: { en: 'Hard', es: 'Difícil' } }
  ];

  // looks a player can pick; the TV draws them (no avatar -> the default look for a kid or a grown-up)
  var AVATARS = [
    { id: 'kid', title: { en: 'Runner', es: 'Corredor' } },
    { id: 'robot', title: { en: 'Robot', es: 'Robot' } },
    { id: 'hero', title: { en: 'Superhero', es: 'Superhéroe' } },
    { id: 'fairy', title: { en: 'Fairy', es: 'Hada' } },
    { id: 'grandparent', title: { en: 'Grandparent', es: 'Abuelo' } },
    { id: 'giant', title: { en: 'Giant', es: 'Gigante' } },
    { id: 'princess', title: { en: 'Princess', es: 'Princesa' } },
    { id: 'prince', title: { en: 'Prince', es: 'Príncipe' } },
    { id: 'doll', title: { en: 'Doll', es: 'Muñeca' } },
    { id: 'bear', title: { en: 'Mama Bear', es: 'Mamá Osa' } },
    { id: 'baby', title: { en: 'Baby', es: 'Bebé' } }
  ];

  var LANGS = [
    { id: 'en', title: 'English' },
    { id: 'es', title: 'Español' },
    { id: 'both', title: 'Both' }
  ];

  var MOVE_SETTINGS = [
    { id: 'jump', title: { en: 'Jump', es: 'Saltar' } },
    { id: 'duck', title: { en: 'Duck', es: 'Agacharse' } },
    { id: 'dodge', title: { en: 'Dodge', es: 'Esquivar' } }
  ];

  /* Call-out wording per move.
     one  = said to a single named player (after the name)
     all  = said to everybody
     solo = the bare command, used for trick calls and as the Spanish echo */
  var MOVES = {
    jump: {
      en: { one: 'jump!', all: 'everybody jump!', solo: 'Jump!' },
      es: { one: 'salta', all: '¡todos a saltar!', solo: '¡Salta!' }
    },
    duck: {
      en: { one: 'duck!', all: 'everybody duck!', solo: 'Duck!' },
      es: { one: 'agáchate', all: '¡todos a agacharse!', solo: '¡Agáchate!' }
    },
    left: {
      en: { one: 'go left!', all: 'everybody go left!', solo: 'Go left!' },
      es: { one: 'a la izquierda', all: '¡todos a la izquierda!', solo: '¡A la izquierda!' }
    },
    right: {
      en: { one: 'go right!', all: 'everybody go right!', solo: 'Go right!' },
      es: { one: 'a la derecha', all: '¡todos a la derecha!', solo: '¡A la derecha!' }
    }
  };

  /* Highest number / last letter index per level (1, 2, 3). */
  var NUMBER_MAX = { 1: 5, 2: 10, 3: 20 };
  var LETTER_COUNT = { 1: 6, 2: 13, 3: 26 };
  var LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  var COUNT_MAX = 6;

  /* art = Spanish definite article ('el', 'la', 'los', 'las'). */
  var ANIMALS = [
    { id: 'cat', emoji: '🐱', en: 'cat', es: 'gato', art: 'el' },
    { id: 'dog', emoji: '🐶', en: 'dog', es: 'perro', art: 'el' },
    { id: 'cow', emoji: '🐮', en: 'cow', es: 'vaca', art: 'la' },
    { id: 'pig', emoji: '🐷', en: 'pig', es: 'cerdo', art: 'el' },
    { id: 'horse', emoji: '🐴', en: 'horse', es: 'caballo', art: 'el' },
    { id: 'frog', emoji: '🐸', en: 'frog', es: 'rana', art: 'la' },
    { id: 'monkey', emoji: '🐵', en: 'monkey', es: 'mono', art: 'el' },
    { id: 'rabbit', emoji: '🐰', en: 'rabbit', es: 'conejo', art: 'el' },
    { id: 'elephant', emoji: '🐘', en: 'elephant', es: 'elefante', art: 'el' },
    { id: 'fish', emoji: '🐟', en: 'fish', es: 'pez', art: 'el' },
    { id: 'chicken', emoji: '🐔', en: 'chicken', es: 'gallina', art: 'la' },
    { id: 'bear', emoji: '🐻', en: 'bear', es: 'oso', art: 'el' },
    { id: 'sheep', emoji: '🐑', en: 'sheep', es: 'oveja', art: 'la' },
    { id: 'turtle', emoji: '🐢', en: 'turtle', es: 'tortuga', art: 'la' },
    { id: 'lion', emoji: '🦁', en: 'lion', es: 'león', art: 'el' },
    { id: 'mouse', emoji: '🐭', en: 'mouse', es: 'ratón', art: 'el' },
    { id: 'bird', emoji: '🐦', en: 'bird', es: 'pájaro', art: 'el' },
    { id: 'bee', emoji: '🐝', en: 'bee', es: 'abeja', art: 'la' },
    { id: 'butterfly', emoji: '🦋', en: 'butterfly', es: 'mariposa', art: 'la' },
    { id: 'giraffe', emoji: '🦒', en: 'giraffe', es: 'jirafa', art: 'la' },
    { id: 'zebra', emoji: '🦓', en: 'zebra', es: 'cebra', art: 'la' },
    { id: 'fox', emoji: '🦊', en: 'fox', es: 'zorro', art: 'el' },
    { id: 'snail', emoji: '🐌', en: 'snail', es: 'caracol', art: 'el' },
    { id: 'camel', emoji: '🐫', en: 'camel', es: 'camello', art: 'el' }
  ];

  var FRUITS = [
    { id: 'apple', emoji: '🍎', en: 'apple', es: 'manzana', art: 'la' },
    { id: 'banana', emoji: '🍌', en: 'banana', es: 'plátano', art: 'el' },
    { id: 'orange', emoji: '🍊', en: 'orange', es: 'naranja', art: 'la' },
    { id: 'strawberry', emoji: '🍓', en: 'strawberry', es: 'fresa', art: 'la' },
    { id: 'grapes', emoji: '🍇', en: 'grapes', es: 'uvas', art: 'las' },
    { id: 'pear', emoji: '🍐', en: 'pear', es: 'pera', art: 'la' },
    { id: 'watermelon', emoji: '🍉', en: 'watermelon', es: 'sandía', art: 'la' },
    { id: 'lemon', emoji: '🍋', en: 'lemon', es: 'limón', art: 'el' },
    { id: 'cherries', emoji: '🍒', en: 'cherries', es: 'cerezas', art: 'las' },
    { id: 'pineapple', emoji: '🍍', en: 'pineapple', es: 'piña', art: 'la' },
    { id: 'peach', emoji: '🍑', en: 'peach', es: 'durazno', art: 'el' },
    { id: 'kiwi', emoji: '🥝', en: 'kiwi', es: 'kiwi', art: 'el' },
    { id: 'coconut', emoji: '🥥', en: 'coconut', es: 'coco', art: 'el' },
    { id: 'carrot', emoji: '🥕', en: 'carrot', es: 'zanahoria', art: 'la' },
    { id: 'corn', emoji: '🌽', en: 'corn', es: 'maíz', art: 'el' },
    { id: 'broccoli', emoji: '🥦', en: 'broccoli', es: 'brócoli', art: 'el' }
  ];

  /* Every word list below has the same row shape as ANIMALS: adding a word is one line.
     Emoji rule: ONE code point that is an emoji by default (no variation selector, no joined
     sequence, no flag), Unicode 12 or older, so the TV's own font has it. */
  var VEHICLES = [
    { id: 'car', emoji: '🚗', en: 'car', es: 'carro', art: 'el' },
    { id: 'bus', emoji: '🚌', en: 'bus', es: 'autobús', art: 'el' },
    { id: 'train', emoji: '🚂', en: 'train', es: 'tren', art: 'el' },
    { id: 'plane', emoji: '🛫', en: 'plane', es: 'avión', art: 'el' },
    { id: 'boat', emoji: '⛵', en: 'boat', es: 'barco', art: 'el' },
    { id: 'bike', emoji: '🚲', en: 'bike', es: 'bicicleta', art: 'la' },
    { id: 'truck', emoji: '🚚', en: 'truck', es: 'camión', art: 'el' },
    { id: 'helicopter', emoji: '🚁', en: 'helicopter', es: 'helicóptero', art: 'el' },
    { id: 'tractor', emoji: '🚜', en: 'tractor', es: 'tractor', art: 'el' },
    { id: 'rocket', emoji: '🚀', en: 'rocket', es: 'cohete', art: 'el' },
    { id: 'ambulance', emoji: '🚑', en: 'ambulance', es: 'ambulancia', art: 'la' }
  ];

  /* Words of each place, by ENVS id: the 'places' lesson asks from the set of the run's environment.
     Ids are unique inside a set (the same word may be in two places). art 'el' before a feminine noun
     that starts with a stressed a ("el ancla") is right: it gives "al ancla". */
  var PLACE_WORDS = {
    school: [
      { id: 'book', emoji: '📖', en: 'book', es: 'libro', art: 'el' },
      { id: 'backpack', emoji: '🎒', en: 'backpack', es: 'mochila', art: 'la' },
      { id: 'ruler', emoji: '📏', en: 'ruler', es: 'regla', art: 'la' },
      { id: 'bell', emoji: '🔔', en: 'bell', es: 'campana', art: 'la' },
      { id: 'clock', emoji: '⏰', en: 'clock', es: 'reloj', art: 'el' },
      { id: 'paint', emoji: '🎨', en: 'paint', es: 'pintura', art: 'la' },
      { id: 'computer', emoji: '💻', en: 'computer', es: 'computadora', art: 'la' }
    ],
    playground: [
      { id: 'ball', emoji: '⚽', en: 'ball', es: 'pelota', art: 'la' },
      { id: 'balloon', emoji: '🎈', en: 'balloon', es: 'globo', art: 'el' },
      { id: 'tree', emoji: '🌳', en: 'tree', es: 'árbol', art: 'el' },
      { id: 'flower', emoji: '🌷', en: 'flower', es: 'flor', art: 'la' },
      { id: 'sun', emoji: '🌞', en: 'sun', es: 'sol', art: 'el' },
      { id: 'rainbow', emoji: '🌈', en: 'rainbow', es: 'arcoíris', art: 'el' },
      { id: 'bike', emoji: '🚲', en: 'bike', es: 'bicicleta', art: 'la' }
    ],
    house: [
      { id: 'house', emoji: '🏠', en: 'house', es: 'casa', art: 'la' },
      { id: 'key', emoji: '🔑', en: 'key', es: 'llave', art: 'la' },
      { id: 'light', emoji: '💡', en: 'light', es: 'luz', art: 'la' },
      { id: 'tv', emoji: '📺', en: 'TV', es: 'televisión', art: 'la' },
      { id: 'phone', emoji: '📱', en: 'phone', es: 'teléfono', art: 'el' },
      { id: 'teddy', emoji: '🧸', en: 'teddy bear', es: 'osito', art: 'el' },
      { id: 'spoon', emoji: '🥄', en: 'spoon', es: 'cuchara', art: 'la' },
      { id: 'broom', emoji: '🧹', en: 'broom', es: 'escoba', art: 'la' }
    ],
    space: [
      { id: 'rocket', emoji: '🚀', en: 'rocket', es: 'cohete', art: 'el' },
      { id: 'planet', emoji: '🪐', en: 'planet', es: 'planeta', art: 'el' },
      { id: 'moon', emoji: '🌙', en: 'moon', es: 'luna', art: 'la' },
      { id: 'star', emoji: '⭐', en: 'star', es: 'estrella', art: 'la' },
      { id: 'alien', emoji: '👽', en: 'alien', es: 'extraterrestre', art: 'el' },
      { id: 'ufo', emoji: '🛸', en: 'UFO', es: 'ovni', art: 'el' },
      { id: 'telescope', emoji: '🔭', en: 'telescope', es: 'telescopio', art: 'el' },
      { id: 'robot', emoji: '🤖', en: 'robot', es: 'robot', art: 'el' }
    ],
    jungle: [
      { id: 'dinosaur', emoji: '🦖', en: 'dinosaur', es: 'dinosaurio', art: 'el' },
      { id: 'tiger', emoji: '🐯', en: 'tiger', es: 'tigre', art: 'el' },
      { id: 'parrot', emoji: '🦜', en: 'parrot', es: 'loro', art: 'el' },
      { id: 'snake', emoji: '🐍', en: 'snake', es: 'serpiente', art: 'la' },
      { id: 'gorilla', emoji: '🦍', en: 'gorilla', es: 'gorila', art: 'el' },
      { id: 'leaf', emoji: '🍃', en: 'leaf', es: 'hoja', art: 'la' },
      { id: 'volcano', emoji: '🌋', en: 'volcano', es: 'volcán', art: 'el' },
      { id: 'egg', emoji: '🥚', en: 'egg', es: 'huevo', art: 'el' }
    ],
    sea: [
      { id: 'whale', emoji: '🐳', en: 'whale', es: 'ballena', art: 'la' },
      { id: 'crab', emoji: '🦀', en: 'crab', es: 'cangrejo', art: 'el' },
      { id: 'octopus', emoji: '🐙', en: 'octopus', es: 'pulpo', art: 'el' },
      { id: 'shark', emoji: '🦈', en: 'shark', es: 'tiburón', art: 'el' },
      { id: 'fish', emoji: '🐠', en: 'fish', es: 'pez', art: 'el' },
      { id: 'shell', emoji: '🐚', en: 'shell', es: 'caracola', art: 'la' },
      { id: 'turtle', emoji: '🐢', en: 'turtle', es: 'tortuga', art: 'la' }
    ],
    candy: [
      { id: 'candy', emoji: '🍬', en: 'candy', es: 'dulce', art: 'el' },
      { id: 'lollipop', emoji: '🍭', en: 'lollipop', es: 'paleta', art: 'la' },
      { id: 'cake', emoji: '🎂', en: 'cake', es: 'pastel', art: 'el' },
      { id: 'cookie', emoji: '🍪', en: 'cookie', es: 'galleta', art: 'la' },
      { id: 'icecream', emoji: '🍦', en: 'ice cream', es: 'helado', art: 'el' },
      { id: 'chocolate', emoji: '🍫', en: 'chocolate', es: 'chocolate', art: 'el' },
      { id: 'popcorn', emoji: '🍿', en: 'popcorn', es: 'palomitas', art: 'las' }
    ],
    castle: [
      { id: 'castle', emoji: '🏰', en: 'castle', es: 'castillo', art: 'el' },
      { id: 'crown', emoji: '👑', en: 'crown', es: 'corona', art: 'la' },
      { id: 'dragon', emoji: '🐉', en: 'dragon', es: 'dragón', art: 'el' },
      { id: 'unicorn', emoji: '🦄', en: 'unicorn', es: 'unicornio', art: 'el' },
      { id: 'key', emoji: '🔑', en: 'key', es: 'llave', art: 'la' },
      { id: 'jewel', emoji: '💎', en: 'jewel', es: 'joya', art: 'la' },
      { id: 'trumpet', emoji: '🎺', en: 'trumpet', es: 'trompeta', art: 'la' }
    ],
    snow: [
      { id: 'penguin', emoji: '🐧', en: 'penguin', es: 'pingüino', art: 'el' },
      { id: 'snowman', emoji: '⛄', en: 'snowman', es: 'muñeco de nieve', art: 'el' },
      { id: 'sled', emoji: '🛷', en: 'sled', es: 'trineo', art: 'el' },
      { id: 'gloves', emoji: '🧤', en: 'gloves', es: 'guantes', art: 'los' },
      { id: 'scarf', emoji: '🧣', en: 'scarf', es: 'bufanda', art: 'la' },
      { id: 'skis', emoji: '🎿', en: 'skis', es: 'esquís', art: 'los' },
      { id: 'pine', emoji: '🌲', en: 'pine tree', es: 'pino', art: 'el' },
      { id: 'mountain', emoji: '🗻', en: 'mountain', es: 'montaña', art: 'la' }
    ],
    pirate: [
      { id: 'ship', emoji: '⛵', en: 'ship', es: 'barco', art: 'el' },
      { id: 'treasure', emoji: '💰', en: 'treasure', es: 'tesoro', art: 'el' },
      { id: 'anchor', emoji: '⚓', en: 'anchor', es: 'ancla', art: 'el' },
      { id: 'parrot', emoji: '🦜', en: 'parrot', es: 'loro', art: 'el' },
      { id: 'palm', emoji: '🌴', en: 'palm tree', es: 'palmera', art: 'la' },
      { id: 'crab', emoji: '🦀', en: 'crab', es: 'cangrejo', art: 'el' },
      { id: 'compass', emoji: '🧭', en: 'compass', es: 'brújula', art: 'la' }
    ],
    spooky: [
      { id: 'ghost', emoji: '👻', en: 'ghost', es: 'fantasma', art: 'el' },
      { id: 'pumpkin', emoji: '🎃', en: 'pumpkin', es: 'calabaza', art: 'la' },
      { id: 'bat', emoji: '🦇', en: 'bat', es: 'murciélago', art: 'el' },
      { id: 'moon', emoji: '🌙', en: 'moon', es: 'luna', art: 'la' },
      { id: 'owl', emoji: '🦉', en: 'owl', es: 'búho', art: 'el' },
      { id: 'wizard', emoji: '🧙', en: 'wizard', es: 'mago', art: 'el' },
      { id: 'broom', emoji: '🧹', en: 'broom', es: 'escoba', art: 'la' },
      { id: 'candy', emoji: '🍬', en: 'candy', es: 'dulce', art: 'el' }
    ]
  };

  /* Fruits used for counting doors ({kind:'count', n, item}). esOne = "un"/"una". */
  var COUNT_ITEMS = [
    { id: 'apple', one: { en: 'apple', es: 'manzana' }, many: { en: 'apples', es: 'manzanas' }, esOne: 'una' },
    { id: 'orange', one: { en: 'orange', es: 'naranja' }, many: { en: 'oranges', es: 'naranjas' }, esOne: 'una' },
    { id: 'lemon', one: { en: 'lemon', es: 'limón' }, many: { en: 'lemons', es: 'limones' }, esOne: 'un' },
    { id: 'strawberry', one: { en: 'strawberry', es: 'fresa' }, many: { en: 'strawberries', es: 'fresas' }, esOne: 'una' }
  ];

  /* Exactly the six shapes the renderer can draw. */
  var SHAPES = [
    { id: 'circle', en: 'circle', es: 'círculo', art: 'el' },
    { id: 'square', en: 'square', es: 'cuadrado', art: 'el' },
    { id: 'triangle', en: 'triangle', es: 'triángulo', art: 'el' },
    { id: 'star', en: 'star', es: 'estrella', art: 'la' },
    { id: 'heart', en: 'heart', es: 'corazón', art: 'el' },
    { id: 'diamond', en: 'diamond', es: 'rombo', art: 'el' }
  ];

  /* Fill colours for shape doors (from the shared palette). */
  var SHAPE_COLORS = ['#6C4DF6', '#FFC93C', '#FF6B6B', '#2ED3A6', '#4FB7FF'];

  /* esF = feminine form, to agree with "la puerta". */
  var COLORS = [
    { id: 'red', color: '#F03A3A', en: 'red', es: 'rojo', esF: 'roja' },
    { id: 'blue', color: '#2F7BFF', en: 'blue', es: 'azul', esF: 'azul' },
    { id: 'yellow', color: '#FFC93C', en: 'yellow', es: 'amarillo', esF: 'amarilla' },
    { id: 'green', color: '#2EBD59', en: 'green', es: 'verde', esF: 'verde' },
    { id: 'orange', color: '#FF8A1F', en: 'orange', es: 'naranja', esF: 'naranja' },
    { id: 'purple', color: '#6C4DF6', en: 'purple', es: 'morado', esF: 'morada' },
    { id: 'pink', color: '#FF7EB6', en: 'pink', es: 'rosa', esF: 'rosa' },
    { id: 'brown', color: '#8B5A2B', en: 'brown', es: 'marrón', esF: 'marrón' },
    { id: 'white', color: '#FFFFFF', en: 'white', es: 'blanco', esF: 'blanca' },
    { id: 'black', color: '#17171C', en: 'black', es: 'negro', esF: 'negra' },
    { id: 'gray', color: '#9AA1AB', en: 'gray', es: 'gris', esF: 'gris' }
  ];

  return {
    LESSONS: LESSONS,
    ENVS: ENVS,
    LEVELS: LEVELS,
    LANGS: LANGS,
    AVATARS: AVATARS,
    MOVE_SETTINGS: MOVE_SETTINGS,
    MOVES: MOVES,
    NUMBER_MAX: NUMBER_MAX,
    LETTER_COUNT: LETTER_COUNT,
    LETTERS: LETTERS,
    COUNT_MAX: COUNT_MAX,
    COUNT_ITEMS: COUNT_ITEMS,
    ANIMALS: ANIMALS,
    FRUITS: FRUITS,
    VEHICLES: VEHICLES,
    PLACE_WORDS: PLACE_WORDS,
    SHAPES: SHAPES,
    SHAPE_COLORS: SHAPE_COLORS,
    COLORS: COLORS
  };
})();

if (typeof module !== 'undefined') { module.exports = RunPlayContent; } else { window.RunPlayContent = RunPlayContent; }
