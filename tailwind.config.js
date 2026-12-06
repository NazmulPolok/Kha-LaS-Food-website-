/** Compiled at build time: `npm run build:css` (writes assets/css/tailwind.css). */
module.exports = {
  content: ['./index.html', './assets/js/**/*.js'],
  theme: {
    extend: {
      screens: { xs: '430px' },
      colors: {
        brand: '#f04e37',
        'brand-hover': '#ff5a43',
        navy: {
          950: '#040d1a', 900: '#07192f', 850: '#091f3a', 800: '#0c233f',
          750: '#0f2b4c', 700: '#13355f', 600: '#1b4376', 500: '#255694'
        }
      }
    }
  },
  plugins: []
};
