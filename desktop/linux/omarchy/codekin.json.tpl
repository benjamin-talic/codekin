{
  "name": "Omarchy",
  "scheme": "{{ mode }}",
  "neutral": [
    "{{ bright_foreground }}",
    "{{ foreground }}",
    "{{ mix background foreground 96% }}",
    "{{ mix background foreground 80% }}",
    "{{ mix background foreground 63% }}",
    "{{ mix background foreground 50% }}",
    "{{ mix background foreground 39% }}",
    "{{ mix background foreground 29% }}",
    "{{ mix background foreground 21% }}",
    "{{ mix background foreground 14% }}",
    "{{ mix background foreground 8% }}",
    "{{ background }}"
  ],
  "keys": {
    "primary": "{{ accent }}",
    "secondary": "{{ magenta }}",
    "accent": "{{ cyan }}",
    "error": "{{ red }}",
    "warning": "{{ yellow }}",
    "success": "{{ green }}"
  },
  "syntax": {
    "keyword": "{{ magenta }}",
    "builtin": "{{ cyan }}",
    "function": "{{ blue }}",
    "string": "{{ green }}",
    "number": "{{ orange }}",
    "comment": "{{ dark_foreground }}",
    "variable": "{{ foreground }}",
    "regexp": "{{ red }}",
    "meta": "{{ yellow }}",
    "selector": "{{ cyan }}",
    "deletion": "{{ red }}"
  }
}
