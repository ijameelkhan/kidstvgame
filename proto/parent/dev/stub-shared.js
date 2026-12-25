/* DEV ONLY — minimal stand-ins for /shared/content.js and /shared/recipe.js so the phone page
   can be checked before Agent RECIPE's real files exist. Never loaded by parent/index.html. */
(function () {
  if (/[?&]nostubs=1/.test(location.search)) { return; }
  window.RunPlayContent = {
    LESSONS: [
      { id: 'numbers', title: { en: 'Numbers', es: 'Números' }, icon: '🔢' },
      { id: 'letters', title: { en: 'Letters', es: 'Letras' }, icon: '🔤' },
      { id: 'animals', title: { en: 'Animals', es: 'Animales' }, icon: '🐱' },
      { id: 'shapes', title: { en: 'Shapes', es: 'Formas' }, icon: '🔺' },
      { id: 'colors', title: { en: 'Colors', es: 'Colores' }, icon: '🎨' },
      { id: 'fruits', title: { en: 'Fruits', es: 'Frutas' }, icon: '🍎' }
    ],
    ENVS: [
      { id: 'school', title: { en: 'School', es: 'Escuela' } },
      { id: 'playground', title: { en: 'Playground', es: 'Parque' } },
      { id: 'house', title: { en: 'House', es: 'Casa' } }
    ]
  };
  window.RunPlayRecipe = {
    defaultSettings: function () {
      return {
        env: 'school', minutes: 2, moves: ['jump', 'duck', 'dodge'], seed: 12345,
        players: [
          { id: 'p1', name: 'Aisha', color: '#FF6B6B', kind: 'kid', mode: 'play', lang: 'both', level: 2, lessons: ['letters', 'animals'] },
          { id: 'p2', name: 'Zayn', color: '#4FB7FF', kind: 'kid', mode: 'play', lang: 'en', level: 1, lessons: ['numbers'] },
          { id: 'p3', name: 'Grandpa', color: '#2ED3A6', kind: 'grownup', mode: 'funny', lang: 'es', level: 3, lessons: ['animals'] }
        ]
      };
    },
    build: function (s) {
      var title = { school: 'School Run', playground: 'Playground Run', house: 'House Run' }[s.env] || 'Run';
      return {
        v: 1, id: 'r-' + s.seed, title: title, env: s.env, durationMs: s.minutes * 60000, players: s.players,
        events: [{ t: 4000, hitT: 8500, type: 'move', target: 'all', banner: { top: 'PIP SAYS', main: 'JUMP!', sub: '' },
          say: [{ lang: 'en', text: 'Pip says, jump!' }], funnyOops: [], move: 'jump', trick: false }]
      };
    }
  };
}());
