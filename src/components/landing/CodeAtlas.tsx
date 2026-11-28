export function CodeAtlas() {
  return (
    <svg
      className="code-atlas"
      viewBox="0 0 600 560"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <pattern
          id="atlas-grain"
          width="7"
          height="7"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="1" cy="1" r=".55" fill="#48483b" opacity=".1" />
        </pattern>
        <pattern
          id="atlas-hatch"
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(28)"
        >
          <path d="M0 0V6" stroke="#4a493c" strokeWidth=".7" />
        </pattern>
      </defs>
      <rect width="600" height="560" fill="#e8e8dc" />
      <rect width="600" height="560" fill="url(#atlas-grain)" />
      <g stroke="#989b85" strokeWidth=".8" opacity=".4">
        <ellipse
          cx="310"
          cy="294"
          rx="228"
          ry="195"
          transform="rotate(-21 310 294)"
        />
        <ellipse
          cx="310"
          cy="294"
          rx="205"
          ry="174"
          transform="rotate(-21 310 294)"
        />
        <ellipse
          cx="310"
          cy="294"
          rx="181"
          ry="153"
          transform="rotate(-21 310 294)"
        />
      </g>
      <circle cx="411" cy="146" r="72" fill="#cb795d" />
      <path
        d="M343 125C362 111 384 107 404 108M345 136C367 118 389 119 421 119M342 147C368 130 404 130 445 138M345 159C377 145 420 149 463 159M354 173C391 163 429 168 471 180M365 186C400 180 438 188 469 196M383 202C407 198 431 204 451 211"
        stroke="#f1e1d1"
        strokeWidth="1.2"
      />
      <g
        stroke="#34392e"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M301 403C295 348 290 303 276 254C264 214 234 185 207 164" />
        <path
          d="M306 402C305 348 300 303 287 256C275 214 243 181 218 158"
          opacity=".4"
          strokeWidth=".8"
        />
        <path d="M290 307C329 288 347 266 352 235C357 204 355 189 363 170" />
        <path d="M280 264C244 263 218 250 196 225C177 201 172 190 152 177" />
        <path d="M297 352C257 342 221 325 200 295C177 264 153 254 130 250" />
        <path d="M300 372C347 351 375 321 390 284C398 266 417 257 438 253" />
        <path d="M335 283C377 292 408 288 433 273" />
        <path d="M250 208C270 185 279 160 274 131" />
        <path d="M196 225C219 212 228 199 225 185" />
        <path d="M201 295C221 285 229 270 226 254" />
        <path d="M390 284C368 265 365 252 369 232" />
        <path d="M263 338C251 355 238 361 221 362" />
        <path d="M348 345C372 351 390 347 407 335" />
      </g>
      <g fill="#6e7a57" stroke="#34392e" strokeWidth="1.2">
        <path d="M250 207C239 179 244 166 259 151C267 175 267 188 250 207Z" />
        <path d="M226 254C205 247 197 235 200 221C219 227 228 236 226 254Z" />
        <path d="M334 284C332 260 341 248 359 241C357 262 351 273 334 284Z" />
        <path d="M347 345C348 324 361 315 380 316C373 334 364 343 347 345Z" />
        <path d="M297 352C281 330 283 314 295 300C307 321 309 336 297 352Z" />
      </g>
      <g stroke="#34392e" strokeWidth="1.2" fill="#f8f6ee">
        <path d="M149 118L221 108L230 160L158 171Z" />
        <path d="M156 115L218 108L225 154L163 164Z" />
        <path d="M240 81L300 86L296 132L236 127Z" />
        <path d="M100 207L156 205L159 250L103 252Z" />
        <path d="M415 213L480 225L472 271L407 259Z" />
        <path d="M387 307L446 298L453 343L394 352Z" />
        <path d="M182 347L230 345L232 380L184 382Z" />
      </g>
      <g stroke="#626550" strokeWidth="1.4" strokeLinecap="round">
        <path d="M169 129L203 124M171 138L209 133M172 147L195 144M250 99L280 101M249 108L285 111M248 117L271 119M113 219L142 218M113 227L135 226M114 236L145 235M427 228L462 235M425 237L453 242M424 246L458 252M402 320L431 316M404 329L440 323M405 337L427 333M194 358L219 357M194 367L214 367" />
      </g>
      <g stroke="#34392e" strokeWidth="1.4" strokeLinejoin="round">
        <path d="M212 419L310 386L403 422L304 459Z" fill="#f8f6ee" />
        <path d="M212 419V442L304 480V459Z" fill="#d8d8c7" />
        <path d="M304 459L403 422V445L304 480Z" fill="url(#atlas-hatch)" />
        <path d="M224 405L311 376L390 407L303 440Z" fill="#f8f6ee" />
        <path d="M224 405V418L303 451V440Z" fill="#f8f6ee" />
        <path d="M303 440L390 407V420L303 451Z" fill="#b8bba3" />
        <path d="M236 391L311 366L378 392L303 420Z" fill="#c77a5f" />
        <path d="M236 391V402L303 430V420Z" fill="#b0644c" />
        <path d="M303 420L378 392V403L303 430Z" fill="#e2b29a" />
      </g>
      <g
        fill="#34392e"
        fontFamily="ui-monospace, monospace"
        fontSize="10"
        letterSpacing="1.1"
      >
        <text x="80" y="111">
          THE FILES
        </text>
        <text x="403" y="98">
          THE CONNECTIONS
        </text>
        <text x="344" y="503">
          THE WAY IN
        </text>
      </g>
      <g stroke="#656b55" strokeWidth=".8" strokeLinecap="round">
        <path d="M115 119L143 139" />
        <path d="M442 106L455 121" />
        <path d="M336 499L315 484" />
      </g>
      <g fill="#cb795d">
        <circle cx="274" cy="79" r="4" />
        <circle cx="104" cy="287" r="3" />
        <circle cx="476" cy="320" r="4" />
      </g>
      <g stroke="#34392e" strokeWidth="1.2">
        <path d="M85 367H100M92.5 359.5V374.5M477 401H488M482.5 395.5V406.5" />
      </g>
    </svg>
  );
}
