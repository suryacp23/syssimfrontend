import React from 'react';
import { useFailureStore } from '@/store/failureStore';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Activity, ServerCrash, Database, Box, Server, Skull, ShieldAlert, Cpu } from 'lucide-react';

export function FailurePanel() {
  const { config, setConfig } = useFailureStore();

  return (
    <div className="w-72 rounded-xl border bg-card shadow-xl">
      <div className="flex items-center gap-2 p-3 border-b border-border/50">
        <h3 className="text-sm font-semibold">Chaos</h3>
      </div>
      
      <div className="p-4 flex flex-col gap-5 overflow-y-auto max-h-[calc(100vh-14rem)] scrollbar-thin">
        
        {/* Component Failures */}
        <div className="flex flex-col gap-3">
          <Label className="text-xs font-semibold text-muted-foreground">Failures</Label>
          <div className="flex items-center justify-between">
            <Label htmlFor="serverCrash" className="flex items-center gap-2 text-sm cursor-pointer">
              <ServerCrash className="w-4 h-4 text-muted-foreground" /> Crash API Server
            </Label>
            <Switch 
              id="serverCrash" 
              checked={config.serverCrash} 
              onCheckedChange={(v: boolean) => setConfig({ serverCrash: v })} 
            />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="dbDown" className="flex items-center gap-2 text-sm cursor-pointer">
              <Database className="w-4 h-4 text-muted-foreground" /> Database Down
            </Label>
            <Switch 
              id="dbDown" 
              checked={config.databaseDown} 
              onCheckedChange={(v: boolean) => setConfig({ databaseDown: v })} 
            />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="redisDown" className="flex items-center gap-2 text-sm cursor-pointer">
              <Box className="w-4 h-4 text-muted-foreground" /> Redis Down
            </Label>
            <Switch 
              id="redisDown" 
              checked={config.redisDown} 
              onCheckedChange={(v: boolean) => setConfig({ redisDown: v })} 
            />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="queueFail" className="flex items-center gap-2 text-sm cursor-pointer">
              <Server className="w-4 h-4 text-muted-foreground" /> Queue Failure
            </Label>
            <Switch 
              id="queueFail" 
              checked={config.queueFailure} 
              onCheckedChange={(v: boolean) => setConfig({ queueFailure: v })} 
            />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="kafkaFail" className="flex items-center gap-2 text-sm cursor-pointer">
              <Activity className="w-4 h-4 text-muted-foreground" /> Kafka Failure
            </Label>
            <Switch 
              id="kafkaFail" 
              checked={config.kafkaFailure} 
              onCheckedChange={(v: boolean) => setConfig({ kafkaFailure: v })} 
            />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="cpuOverload" className="flex items-center gap-2 text-sm cursor-pointer">
              <Cpu className="w-4 h-4 text-muted-foreground" /> CPU Overload
            </Label>
            <Switch 
              id="cpuOverload" 
              checked={config.cpuOverload} 
              onCheckedChange={(v: boolean) => setConfig({ cpuOverload: v })} 
            />
          </div>
        </div>

        <div className="h-px bg-border/50" />

        {/* Network Failures */}
        <div className="flex flex-col gap-3">
          <Label className="text-xs font-semibold text-muted-foreground">Network</Label>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-sm">Network Delay</Label>
              <span className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">{config.networkDelay}ms</span>
            </div>
            <Slider 
              value={[config.networkDelay]} 
              max={1000} 
              step={50} 
              onValueChange={(v: number | readonly number[]) => setConfig({ networkDelay: Array.isArray(v) ? v[0] : (v as number) })} 
            />
          </div>
          <div className="space-y-3 mt-2">
            <div className="flex items-center justify-between">
              <Label className="text-sm flex items-center gap-1.5">
                <Skull className="w-4 h-4 text-muted-foreground" /> Packet Loss
              </Label>
              <span className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">{config.packetLoss}%</span>
            </div>
            <Slider 
              value={[config.packetLoss]} 
              max={100} 
              step={5} 
              onValueChange={(v: number | readonly number[]) => setConfig({ packetLoss: Array.isArray(v) ? v[0] : (v as number) })} 
            />
          </div>
        </div>

        <div className="h-px bg-border/50" />

        {/* Protection */}
        <div className="flex flex-col gap-3">
          <Label className="text-xs font-semibold text-muted-foreground">Protection</Label>
          
          <div className="flex items-center justify-between">
            <Label htmlFor="circuitBreaker" className="flex items-center gap-2 text-sm cursor-pointer">
              <ShieldAlert className="w-4 h-4 text-muted-foreground" /> Circuit Breaker
            </Label>
            <Switch 
              id="circuitBreaker" 
              checked={config.circuitBreakerEnabled} 
              onCheckedChange={(v: boolean) => setConfig({ circuitBreakerEnabled: v })} 
            />
          </div>

          <div className="space-y-3 mt-2">
            <div className="flex items-center justify-between">
              <Label className="text-sm">Timeout</Label>
              <span className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">{config.timeout > 0 ? `${config.timeout}ms` : 'Off'}</span>
            </div>
            <Slider 
              value={[config.timeout]} 
              max={5000} 
              step={100} 
              onValueChange={(v: number | readonly number[]) => setConfig({ timeout: Array.isArray(v) ? v[0] : (v as number) })} 
            />
          </div>

          <div className="space-y-3 mt-2">
            <div className="flex items-center justify-between">
              <Label className="text-sm">Retries</Label>
              <span className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">{config.retryCount}</span>
            </div>
            <Slider 
              value={[config.retryCount]} 
              max={5} 
              step={1} 
              onValueChange={(v: number | readonly number[]) => setConfig({ retryCount: Array.isArray(v) ? v[0] : (v as number) })} 
            />
          </div>
        </div>

      </div>
    </div>
  );
}
