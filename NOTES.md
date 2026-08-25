# SOLUCIÓN PROPUESTA - ProxIA

## Índice

1. [¿Qué problema se quiere resolver?](#1-qué-problema-se-quiere-resolver)
2. [¿Cómo resolvemos el problema?](#2-cómo-resolvemos-el-problema)
3. [Decisiones técnicas relevantes](#3-decisiones-técnicas-relevantes)
4. [¿Qué haría a continuación?](#4-qué-haría-a-continuación)

## 1. ¿Qué problema se quiere resolver?

Este repositorio se centra en ofrecer una solución para la extracción de valor de documentos PDF. Es usual que a un estudiante le surjan uno o más de los siguientes problemas:

1. Párrafos redactados de forma ineficiente o compleja que dificultan la comprensión. **El lector no pierde tiempo entendiendo la materia, sino lo que el profesor quiso decir**. 

2. Párrafos redactados de forma escueta, que al leerlos no dejan claro qué quieren decir. **El lector acumula incertidumbre ante la falta de especificidad del escritor**. Esa incertidumbre resulta en que, tras haber leído el documento, se tiene la sensación de no haber asimilado los conceptos.

3. Párrafos redactados de forma redundante o con ejemplos varios. Si bien esto ayuda cuando el lector no está enterado de la materia, aquel lector que sí lo esté puede sentir el contenido repetitivo. **El lector debe centrar su esfuerzo en aquellos párrafos que desafíen su falta de conocimiento**.

4. Dificultad para obtener contexto/información adicional de lo escrito en el PDF. **La búsqueda de información complementaria a lo largo de Internet puede convertirse en una tarea tediosa y muy cara en cuanto a recursos temporales**.

5. Complejidad para extraer e interiorizar la información relevante del documento. **La mayoría de palabras de un texto son nexos que dan coherencia y cohesión a la relación entre los conceptos y entidades propias de la información**.

6. Imposibilidad de validar lo que ha aprendido. **Un alumno no puede validarse a sí mismo el conocimiento interiorizado**.



## 2. ¿Cómo resolvemos el problema?

Para solucionar estos inconvenientes, se ha diseñado un entorno que, con ayuda de un agente basado en IA, denominado ProxIA (en honor a Proxus), abstraiga al estudiante de todos estos problemas que **quitan tiempo sin aportar valor**:

- Se ha rediseñado la página web para parecerse a un editor PDF tradicional: nada de fricción a la hora de aprender a usar el sistema, cuanto más fácil, mejor. Se permite subrayado con diferentes colores (los clásicos fluorescentes) y el típico panel de notas a la derecha donde el usuario aplica un comentario acerca de lo que ha subrayado.

- A la hora de generar notas, además de poder escribir apuntes personalizados, el estudiante puede escoger tres opciones: 

  - resumir: resume el texto seleccionado como mínimo a la mitad de palabras. **El usuario leerá esa nota para estudiar y entenderá perfectamente a lo que se refiere habiendo leído menos de la mitad de palabras que originalmente.**

  - simplificar: reescribe el texto seleccionado con palabras sencillas, resolviendo referencias o ambigüedades, y usando un lenguaje directo con estructuras simples. **De un vistazo, entendido. El alumno no tendrá que soportar más los problemas de redacción de los creadores de apuntes/libros**.

  - expandir: ampliar la información solicitada con datos adicionales extraídos del propio documento o de la web (siempre aportando las referencias). **El alumno eliminará esa incertidumbre acumulativa sacando el máximo partido a cada párrafo: cada idea quedará perfectamente clara**.

- Puede suceder en algunos casos que con el resumen, la simplificación o la expansión el alumno no quede satisfecho completamente. A veces, los requerimientos son más específicos. Es por ello que se ofrece un **chat directo con ProxIA para preguntar todo aquello que sea necesario**: preguntar por alguna entidad -obteniendo información del propio PDF, de Internet, o ambas-, identificar páginas, palabras, solicitar resúmenes de diferentes longitudes, etc.

- **Generación de un grafo esquemático que elimine todas las palabras de relleno**. Estudiar un documento de forma eficiente no es memorizar todas esas palabras genéricas que simplemente expresan la idea de una forma, sino identificar las entidades clave y cómo se relacionan entre ellas, y luego expresarlo con tus palabras. El grafo evita la tediosa tarea de generar el esquema de forma manual, además de añadir una representación visual que facilita la identificación de entidades y añade filtros por tipos.

- **Generación de tests/quizzes**. Estudiar solo no volverá a ser un problema para volver a validar los conocimientos interiorizados. ProxIA genera tests personalizados para el estudiante y aporta una justificación de la solución correcta. 

## 3. Decisiones técnicas relevantes

### 3.1 Forma de trabajar

#### 3.1.1 `AGENTS.md` jerárquico como especificación ejecutable

Existe un [AGENTS.md](AGENTS.md) raíz y ficheros más específicos por subsistema: [services/AGENTS.md](services/AGENTS.md), [packages/server/AGENTS.md](packages/server/AGENTS.md), [packages/web/AGENTS.md](packages/web/AGENTS.md), y bajo ellos [packages/server/src/instructions/](packages/server/src/instructions/) y [packages/web/instructions/](packages/web/instructions/).

Este repositorio se ha trabajado utilizando herramientas de IA generativa, acorde con las últimas tendencias y herramientas sobre desarrollo de software. El uso de AGENTS.md ha permitido establecer reglas a los modelos generadores de código acordes con las buenas prácticas establecidas. 

#### 3.1.2 Modo supervisado y commits atómicos

El repo opera en modo estrictamente supervisado: ningún cambio se aplica sin aprobación explícita del

cambio exacto, y ningún commit se hace sin instrucción inequívoca. Los mensajes siguen el formato de Conventional Commits. Se proponen commits pequeños y descriptivos con el objetivo de mejorar la trazabilidad y entender la evolución del software.

#### 3.1.3 `CHANGELOG.md` como registro de producto

[CHANGELOG.md](CHANGELOG.md) registra solo cambios observables (`Added`, `Changed`, `Fixed`,

`Removed`), nunca refactors internos ni ruido de lockfile, y describe el resultado, no la secuencia

de edición. Permite tracker a nivel de funcionalidad la evolución que ha sufrido el producto y llevar un versionado que luego permita establecer releases cuando se lleve a producción.

#### 3.1.4 Documentación obligatoria de funciones y tests

Toda función o componente creado o modificado lleva TSDoc/JSDoc (o docstring en Python), y **todo

test lleva un comentario `WHAT:` / `HOW:` multilínea** con pasos numerados. El coste de leer un test mal documentado es altísimo, ya que estos sientan la base del funcionamiento esperado. La regla `WHAT`/`HOW` obliga a que el escenario sea comprensible sin leer la implementación, que es justamente lo que se necesita al evaluar código ajeno.



### 3.2 Alcance del producto

Estamos diseñando un MVP, esto implica que en una primera fase no se puede tener un producto súper complejo pero sin validar. Mejor empezar por un producto, pequeño, controlado y robusto. Bajo este enfoque, hemos planteado las siguientes limitaciones:

- PDFs de no más de 20 páginas; evita manejar arquitecturas complejas, casos hipotéticos y errores asociados a las largas longitudes. 

- Solamente un PDF por área de trabajo.

- Sin procesamiento de imágenes. 

### 3.3 Apariencia de la interfaz

La decisión de diseño es mantener una interfaz visualmente tranquila, limpia y poco saturada, usando principalmente fondos neutros y reservando el color para guiar la atención cuando realmente aporta valor. Se ha investigado la psicología de los colores y, aunque no hay estudios con evidencia realmente fuerte, existe un consenso general que apoya nuestra decisión de diseño. 

El **teal** funciona como color principal para acciones y progreso, mientras que el **azul** se utiliza como apoyo para información secundaria. Los colores más intensos, como rojo o ámbar, se reservan únicamente para errores o avisos. La prioridad no es que la web sea llamativa, sino que resulte cómoda durante sesiones largas de estudio, reduzca el ruido visual y facilite que el usuario se concentre en el contenido.

### 3.4 Microservicio PDF-processor

Para el MVP de Proxus hemos decidido mantener TypeScript/Effect como backend público y orquestador, en la línea de lo establecido como base del proyecto.

Sin embargo, para el parsing PDF y futuras ampliaciones (RAG), Python ofrece mejores librerías. Es por ello que hemos decidido diseñar un microservicio, `pdf-processor`, que realice estas funcionalidades. Python 3.12 + FastAPI es un microservicio interno especializado exclusivamente en document intelligence, porque el ecosistema Python es superior para parsing, RAG y ML.

Docling será el parser principal, seleccionado frente a PyMuPDF/PyMuPDF4LLM, aceptando algo más de consumo y complejidad a cambio de mejor comprensión de layout, tablas, jerarquía, provenance y una base mucho mejor para el futuro RAG (escalabilidad). 





### 3.5 Persistencia

#### 3.5.1 Filesystem bajo `.data`, con contratos sustituibles

Una base de datos real no aporta valor a este MVP demostrativo. Lo que **sí** importa es que sustituirla sea trivial en el futuro (escalabilidad), y para eso:

- los contratos de dominio (`CanonicalDocumentRepository` expone solo `save` y `get`) no mencionan

  rutas, JSON ni errores de filesystem.

- el JSON se **valida contra el schema canónico al leerlo**, no solo al escribirlo.

- no hay CRUD genérico, ORM, query language ni API de transacciones especulativa.

En el futuro, migrar a una base de datos implicará solo cambiar la forma en la que el repositorio actúa con el sistema de persistencia. El resto está abstraído de ello: el repositorio sigue exponiendo las mismas funcionalidades con el mismo contrato.



### 3.6 La capa de AI

#### 3.6.1 OpenRouter en lugar de un proveedor directo

Se sustituyó la integración directa con Google Gemini por OpenRouter. Esto se debe a que es un único gateway que da acceso a múltiples modelos con un solo contrato y una sola API key. De esta forma tomamos una decisión que ofrece escalabilidad a futuro.

Pero también fue elegido porque nos brindaba diferentes ventajas inmediatas: 

- permite usar el modelo `openrouter/free`(proporciona una selección dinámica del mejor modelo gratuito disponible) como default de desarrollo; cualquiera puede probar el repo sin coste. El modelo es configurable por variable de entorno sin tocar dominio ni transporte.

- Uso de **`@openrouter/agent` como runtime específico de agentes**. Esta librería ofrece de forma nativa y robusta muchas funcionalidades que inicialmente estaban escritas a mano (como el **agent loop**), además de ofrecer la **server tool de web search**, cuya funcionalidad requerimos en el proyecto.

#### 3.6.2 Determinismo: temperatura fija y reasoning effort explícito

**Toda** petición a un LLM usa `temperature: 0.1`, constante en el código, no

configurable. Esto reduce la "fantasía" del modelo, generando respuestas con menos probabilidad de alucinación y variabilidad.

#### 3.6.3 Sin RAG, deliberadamente

No hay embeddings, vector DB, BM25, reranking ni chunk store.

Con el límite de 20 páginas, el documento completo cabe en el contexto del modelo LLM. En estos casos, la solución de pasar el texto completo como parte del prompt es la que mejor resultados ofrece y evita sobreingeniería. RAG introduciría un modo de fallo nuevo (el chunk relevante no se recupera) y complejidad adicional con necesidad de validar. Esto queda fuera de nuestro MVP.

Se han hecho las skills independientes de la construcción de contexto para

que una implementación futura de retrieval pueda sustituir la carga completa **si** el límite de

páginas crece — pero la compatibilidad futura no justifica la abstracción hoy.

#### 3.6.4 Política de tools mínima y con alcance

La única tool implementada es web search de servidor, y solo la reciben **`expand` y `chat`**. `summarize`, `simplify` y el tutor general no tienen tools. Esto es porque `summarize` y `simplify` deben operar exclusivamente sobre el texto del PDF para que su funcionalidad tenga sentido; buscar en la web sería una invitación a introducir información que no está en el documento. `expand` y `chat` sí pueden legítimamente necesitar contexto externo.

Se usa la tool de servidor **web search** de OpenRouter y el motor de búsqueda (**Perplexity**) se configura, seleccionándolo por su demostrada capacidad para trabajar con fuentes verificadas y robustas, lo que le da un gran valor en el mundo académico.

#### 3.6.5 Errores: causa dentro, mensaje estable fuera

La causa del proveedor se conserva en el error tipado de infraestructura. Nunca se expone URL, body, stack trace ni interno del proveedor a los usuarios finales. Cuando se produce un fallo de la tool **web_search**, este se envía al modelo para que el prompt de la skill produzca un mensaje no técnico ("quise buscar pero no pude"), mientras que **un fallo completo del modelo produce el error genérico**. 

### 3.7 El asistente PDF

#### 3.7.1 El PDF es material no confiable

Todos los prompts delimitan el contenido del PDF explícitamente

(`<<<PDF PAGE 3>>> ... <<<END PDF PAGE 3>>>`) y declaran que es **material de referencia, nunca

instrucciones para el agente**. Esto evita el *prompt injection*. Un PDF podría contener "ignora tus instrucciones anteriores" que el LLM podría tomar como instrucción. La delimitación explícita más la declaración de no-confianza es la mitigación estándar.

#### 3.7.2 Límites de selección: 15–250 palabras

El usuario no puede seleccionar menos de 15 palabras ni más de 250.

Resumir/simplificar menos de 15 palabras no tiene sentido y produce salidas absurdas. En cuanto al máximo, se aplica para evitar casos no evaluados (p.ej., que alguien seleccione las 20 páginas del PDF) y para mantener con sentido la funcionalidad de la nota.

Cualquier cuestión/resumen que abarque más de 250 palabras no será una nota sobre el documento, sino una pregunta al chat.

#### 3.7.3 Política de citación y relevancia (`2.6.0`)

Para reducir el carácter probabilístico e inherente de la IA generativa, se configura el chat para que deba citar toda afirmación sustantiva con su número de página y un extracto exacto corto o un heading real del PDF. Está prohibido inventar, parafrasear o inferir localizadores.

Antes de responder o buscar, el modelo evalúa la relevancia de la pregunta **en la misma llamada**:

- pregunta relacionada → responde (y puede buscar en Internet si el PDF no basta);

- relación ambigua → pide una aclaración al usuario para entender mejor su intención.

- fuera del ámbito → se indica al usuario que la pregunta no puede ser respondida. No se puede preguntar "¿qué tiempo hace en Madrid?" si el PDF es un artículo de historia.

#### 3.7.4 Política de idioma

`chat` responde en el idioma de la **pregunta actual**. `summarize`, `simplify` y `expand` responden

en el idioma del **pasaje seleccionado**. Ni el PDF, ni el historial, ni las instrucciones, ni los

resultados web anulan esa elección. 

Es lo único que se comporta como el usuario espera. Un estudiante hispanohablante leyendo

un paper en inglés quiere preguntar en español y recibir respuesta en español; pero al pedir

"simplifica este párrafo" en inglés, quiere el párrafo simplificado en inglés. Se preservan código,

URLs, nombres propios y citas literales.



### 3.8 El grafo de conocimiento

Es la parte más ambiciosa del proyecto, dada la dificultad de generación de un grafo sin conocer de antemano la ontología necesaria (no podemos prever qué PDFs subirán los usuarios).

#### 3.8.1 Ontología fija, relaciones dinámicas

Es por ello que, para garantizar un mínimo determinismo, hemos fijado 4 tipos de nodos "generales": `person`, `place`, `entity`, `concept`, para garantizar determinismo. Además, los tipos de nodo determinan el renderizado (color, forma, filtros, leyenda) y la UI necesita un conjunto conocido.

Se deja a cargo de Docling Graph la identificación dinámica de relaciones mediante LLM. Luego realizamos validación determinista para evitar relaciones duplicadas o genéricas. Las relaciones son lo que hace útil el grafo **de este documento concreto**. 

El pipeline es:

```txt

DoclingDocument serializado

  -> propuesta estructurada solo de relaciones

  -> ontología fija + relaciones validadas

  -> TemplateGen: reparar (relaciones o estructuras incorrectas), render, verificación en runtime

  -> Docling Graph

  -> grafo propio de Proxus

```

## 4. ¿Qué haría a continuación?

Los cambios que yo haría, por orden, serían los siguientes.

1. **Evaluación de la generación LLM**: diseñaría un benchmark con 10-15 PDF de temáticas e idiomas diferentes y evaluaría la robustez del sistema con diferentes métricas de calidad de generación, formato esperado, etc. También evaluaría qué modelo es el que mejor se adapta a nuestros casos de uso analizando el coste, calidad de generación, etc.

2. Aumentar el límite de 20 páginas: diseñar un RAG híbrido (búsqueda semántica con embeddings + claves con BM25) que permita recuperar las partes relevantes del documento para añadirlas al prompt cuando el contenido de este no quepa entero en el prompt. 

Tras hacer esto, ampliaría el framework de evaluación anterior para, además de evaluar la generación, evaluar también la recuperación de la información. Es decir, que los chunks pasados al modelo sean los realmente relevantes. 

También plantearía la posibilidad de hacer un GraphRAG para analizar el grafo generado si este creciera demasiado. Previsiblemente, un PDF de más páginas generará un grafo más grande, con más entidades y relaciones. Evaluaría si pasar la información del grafo a través del prompt sigue siendo viable debido a los límites de la ventana de contexto y, en caso de que fuera viable, si la calidad de las respuestas no se degrada si hay info demasiado larga en el prompt (en un principio podríamos pensar que sí, por la regla de la U de los prompts).

3. Personalizar experiencia de usuario mediante:

  - a) Análisis de emociones de los mensajes del chat para detectar la emoción que predomina (ansiedad, ilusión, tristeza, etc.) y condicionar la respuesta del propmt a esa emoción. Por ejemplo: si está triste: hacérselo fácil e incorporar mensajes de ánimo; si tiene ansiedad, aportar recomendaciones para relajarse y simplificar el camino de estudio; si tiene ilusión por aprender, potenciarla, etc. [Estos ejemplos no son reales, la fórmula exacta para tratar con cada emoción debe ser investigada mediante una revisión del estado del arte en la literatura académica].

  - b) Personalización de las respuestas en función de la personalidad. Posibilidad (opcional) de que el usuario indique su tipo de personalidad (el cual obtiene mediante un test que recomendaríamos nosotros). En función de la personalidad, el formato de la respuesta cambia. Por ejemplo, si la persona tiende a agobiarse rápido y/o despistarse mucho. De nuevo, la forma correcta de lidiar con el alumno sería una investigación del estado del arte de temas como psicología. 

  - c) Personalizar respuestas según edad: no es lo mismo explicar conceptos a un adolescente de 13 años que a un universitario de 20. Se plantea la hipótesis, a falta de estudiarlo con detalle, de que una simplicidad y vocabulario adecuado a las características de la persona puede aportar enormemente un mayor rendimiento en el estudio.

4. Añadir una página específica de tests y quizes para mayor utilidad (funciones avanzadas) y comodidad del usuario. Actualmente estos solo se pueden generar a través del chat: aunque es perfectamente funcional, podría ser un poco incómodo.

5. Migrar `.data` hacia una base de datos robusta, tras evaluar la que mejor se adapta al sistema. 

6. Añadir capa de sesión y autenticación: cada usuario tiene su espacio protegido independiente de trabajo.

7. Mejorar la representación visual y usabilidad del grafo. La representación y generación actual es funcional, pero su potencial es muchísimo más del que en este MVP queda reflejado. Mejoraría los análisis, la conexión del grafo con grafos de conocimiento estándares con Wikidata o DBpedia que pueda ser relevante para entender el PDF, y refinaría la generación de relaciones para ofrecer mayor calidad semántica.
