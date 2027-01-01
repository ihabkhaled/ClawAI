// The Prisma 8 `contract`, `migration` and `db` commands without the `prisma` package.
//
// `prisma` also carries Prisma's hosting tools (about 650 MB of dependencies). Those are for a
// developer's machine, so `prisma` is a devDependency and a production image runs the same commands
// from @prisma/orm-toolchain, which the runtime needs anyway.
import { runOrmBin } from '@prisma/orm-toolchain/cli';

await runOrmBin();
