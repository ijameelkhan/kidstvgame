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
    { id: 'fruits', title: { en: 'Fruits', es: 'Frutas' }, icon: '🍎' }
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
    { id: 'pirate', title: { en: 'Pirate beach', es: 'Playa pirata' }, runTitle: 'Pirate Run' }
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
    { id: 'turtle', emoji: '🐢', en: 'turtle', es: 'tortuga', art: 'la' }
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
    { id: 'pineapple', emoji: '🍍', en: 'pineapple', es: 'piña', art: 'la' }
  ];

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
    { id: 'brown', color: '#8B5A2B', en: 'brown', es: 'marrón', esF: 'marrón' }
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
    SHAPES: SHAPES,
    SHAPE_COLORS: SHAPE_COLORS,
    COLORS: COLORS
  };
})();

if (typeof module !== 'undefined') { module.exports = RunPlayContent; } else { window.RunPlayContent = RunPlayContent; }
