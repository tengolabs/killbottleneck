/** @type {import('tailwindcss').Config} */
module.exports = {
    // `dark:` follows the surface that is really painted, not the mode: lib/theme.js sets .kb-dark-surface from
    // the luminance of --background (a skin may be dark in its light section — the default one is). The class
    // strategy with another class name keeps the generated selectors exactly as they were.
    darkMode: ["class", ".kb-dark-surface"],
    content: ["./index.html", "./src/**/*.{ts,tsx,js,jsx}"],
  theme: {
  	extend: {
  		// Shape, depth and motion read the derived tokens of src/styles/tokens.css, so the 93 shadows and
  		// 192 transitions written as utilities change in one place. `--radius` is the skin's own value and
  		// `--radius-k` the look's scale; a square skin (radius 0) stays square at every size.
  		borderRadius: {
  			DEFAULT: 'calc((var(--radius) - 4px) * var(--radius-k))',
  			sm: 'calc((var(--radius) - 4px) * var(--radius-k))',
  			md: 'calc((var(--radius) - 2px) * var(--radius-k))',
  			lg: 'calc(var(--radius) * var(--radius-k))',
  			xl: 'calc(var(--radius) * 1.5 * var(--radius-k))',
  			'2xl': 'calc(var(--radius) * 2 * var(--radius-k))'
  		},
  		boxShadow: {
  			sm: 'var(--elev-1)',
  			DEFAULT: 'var(--elev-1)',
  			md: 'var(--elev-2)',
  			lg: 'var(--elev-3)',
  			xl: 'var(--elev-4)',
  			'2xl': 'var(--elev-4)'
  		},
  		transitionDuration: {
  			DEFAULT: 'var(--motion-fast)'
  		},
  		transitionTimingFunction: {
  			DEFAULT: 'var(--ease-out)'
  		},
  		// small type by name instead of text-[11px] written by hand; no line-height on purpose (heights stay)
  		fontSize: {
  			'2xs': 'var(--text-2xs)',
  			'3xs': 'var(--text-3xs)',
  			'4xs': 'var(--text-4xs)'
  		},
  		colors: {
  			background: 'hsl(var(--background))',
  			foreground: 'hsl(var(--foreground))',
  			card: {
  				DEFAULT: 'hsl(var(--card))',
  				foreground: 'hsl(var(--card-foreground))'
  			},
  			popover: {
  				DEFAULT: 'hsl(var(--popover))',
  				foreground: 'hsl(var(--popover-foreground))'
  			},
  			primary: {
  				DEFAULT: 'hsl(var(--primary))',
  				foreground: 'hsl(var(--primary-foreground))'
  			},
  			secondary: {
  				DEFAULT: 'hsl(var(--secondary))',
  				foreground: 'hsl(var(--secondary-foreground))'
  			},
  			muted: {
  				DEFAULT: 'hsl(var(--muted))',
  				foreground: 'hsl(var(--muted-foreground))'
  			},
  			accent: {
  				DEFAULT: 'hsl(var(--accent))',
  				foreground: 'hsl(var(--accent-foreground))'
  			},
  			destructive: {
  				DEFAULT: 'hsl(var(--destructive))',
  				foreground: 'hsl(var(--destructive-foreground))'
  			},
  			border: 'hsl(var(--border))',
  			input: 'hsl(var(--input))',
  			ring: 'hsl(var(--ring))',
  			chart: {
  				'1': 'hsl(var(--chart-1))',
  				'2': 'hsl(var(--chart-2))',
  				'3': 'hsl(var(--chart-3))',
  				'4': 'hsl(var(--chart-4))',
  				'5': 'hsl(var(--chart-5))'
  			},
  			sidebar: {
  				DEFAULT: 'hsl(var(--sidebar-background))',
  				foreground: 'hsl(var(--sidebar-foreground))',
  				primary: 'hsl(var(--sidebar-primary))',
  				'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
  				accent: 'hsl(var(--sidebar-accent))',
  				'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
  				border: 'hsl(var(--sidebar-border))',
  				ring: 'hsl(var(--sidebar-ring))'
  			}
  		},
  		fontFamily: {
  			heading: ['var(--font-heading)'],
  			body: ['var(--font-body)'],
  			display: ['var(--font-display)'],
  			mono: ['var(--font-mono)']
  		},
  	}
  },
  plugins: [require("tailwindcss-animate")],
}
