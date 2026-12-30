# Material by others

## Icons

Several icons in `src/lib/components/ui/icons.ts` are taken from or based on
[Feather](https://github.com/feathericons/feather), which is under the MIT license:

> The MIT License (MIT)
>
> Copyright (c) 2013-2023 Cole Bemis
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
> associated documentation files (the "Software"), to deal in the Software without restriction, including
> without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
> following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial
> portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
> LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
> NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
> WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
> SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

Some of them (for example `trending`) are taken from or based on
[Lucide](https://github.com/lucide-icons/lucide), which is under the ISC license:

> ISC License
>
> Copyright (c) 2026 Lucide Icons and Contributors
>
> Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is
> hereby granted, provided that the above copyright notice and this permission notice appear in all copies.
>
> THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE
> INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE
> FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
> OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING
> OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

## Lettering and fonts

The app icon "schriftzug" is lettering drawn from outlines of
[Inter](https://github.com/rsms/inter) (SIL Open Font License 1.1). The text in the screenshots is set in
Inter as well. No font files are included; the app uses the font of the device.

## Index data

`src/lib/data/indices.ts` holds rounded approximations of how common stock indices are divided, entered by
hand from public factsheets. MSCI, FTSE and other index names are trademarks of their owners. This project
is not connected to index providers, fund providers, Yahoo or the European Central Bank.

## Packages

The npm packages and their versions are listed in `package-lock.json`. Each brings its own license text in
`node_modules`. They use permissive licenses (MIT, ISC, BSD, Apache 2.0, Blue Oak). `lightningcss`, which is
only used while building, is under the MPL 2.0.
