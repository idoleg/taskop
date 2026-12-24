#!/usr/bin/env node

import { main } from './main.ts';

await main({ argv: process.argv.slice(2) });
