.PHONY: build watch run dev clean check checks

build:
	pn exec tsc --incremental

watch:
	pn exec tsc --build --watch --preserveWatchOutput

run: 
	node .

clean:
	rm -rf dist
	rm -rf node_modules
	rm tsconfig.tsbuildinfo
	rm .prettiercache

run-worker-mentions:
	node dist/worker-queues/mentions.js

run-worker-dms:
	node dist/worker-queues/dms.js

run-worker-plinko:
	node dist/worker-queues/plinko.js

dev: build
	trap 'kill 0' EXIT; \
	$(MAKE) watch & \
	$(MAKE) run & \
	$(MAKE) run-worker-mentions & \
	$(MAKE) run-worker-dms & \
	$(MAKE) run-worker-plinko

checks:
	CI=true pnpm lint
	CI=true pnpm format:check

check: checks
	$(MAKE) build
