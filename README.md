# Agente Fílmico

Agente Fílmico es un mediador conversacional del archivo MAFI. Te permite explorar los microdocumentales chilenos del Movimiento de Acción por la Infancia (2011–2024) haciendo preguntas en lenguaje natural sobre temas, lugares o sensaciones. El agente sugiere planos, explica por qué los eligió y propone rutas para seguir indagando.

## Enfoque y orientación del proyecto

- **Archivo que se co-narra**: el agente conversa contigo para construir recorridos dentro del archivo, no solo entrega resultados literales.
- **Investigación-creación**: está pensado para docentes, mediadores culturales y personas curiosas que quieran relacionar los planos con ideas, emociones o contextos históricos.
- **Mediación pedagógica**: responde en español y en segunda persona, diferenciando lo que proviene del archivo MAFI de referencias más generales.

## Plataformas y frameworks utilizados

- **Next.js**: framework para la interfaz web y la navegación fluida.
- **Vercel**: plataforma donde se aloja la aplicación y se gestionan los despliegues.
- **Vercel AI Gateway**: conecta con los modelos de IA de forma segura y escalable.
- **AI SDK**: librería que facilita el uso de modelos de IA, embeddings y respuestas estructuradas.
- **Chat SDK**: capa que aporta la experiencia de chat, historial, workspaces y artifacts visuales.
- **Postgres + Drizzle + pgvector**: base de datos que guarda los planos y sus representaciones vectoriales para buscar por similitud.
- **Vimeo**: alojamiento de los videos; la aplicación integra su reproductor para mostrar los planos recomendados.

No necesitas conocer los detalles técnicos para usar Agente Fílmico; esta lista es solo contexto.

## Modo de uso (alto nivel)

1. Entra al sitio y escribe una pregunta o consigna (por ejemplo: "Busco planos que muestren el atardecer en el desierto" o "¿Cómo aparece el trabajo comunitario en los registros de MAFI?").
2. Revisa las recomendaciones de planos: cada uno incluye un título, el motivo de la sugerencia y el video reproducible desde Vimeo.
3. Usa las preguntas sugeridas o pide nuevas rutas para seguir explorando atmósferas, lugares, personajes o gestos que te interesen.

## Limitaciones y estado actual

- El sistema se basa en el archivo MAFI (2011–2024); no cubre todo el audiovisual chileno.
- Es un proyecto en desarrollo y puede ajustarse según el feedback de quienes lo usan.
