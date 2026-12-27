#!/usr/bin/env python3
"""Control automático de las alertas del SMN que muestra el tablero (data/pron.json, lista "smn").

En cada vuelta de la vigilancia:
1) quita las alertas vencidas (su hora de fin ya pasó);
2) quita las repetidas: dos avisos del mismo nivel y fenómeno, con horarios que se pisan, donde los departamentos de
   uno ya están todos en el otro (por ejemplo, el resumen del COE de un aviso que el SMN ya publicó). Se queda el del
   canal oficial del SMN; si los dos son del mismo origen, el más detallado (menos departamentos u horario más corto);
3) si el canal oficial del SMN está al día (consultado hace menos de 3 horas), quita las alertas que ese canal ya no
   trae, aunque otra fuente las siga mostrando;
4) deja constancia en data/registro/control_alertas.csv y avisa si quedaron superposiciones reales por departamento.
Solo escribe pron.json si algo cambió. Nunca falla con error.
"""
import csv, json, os, sys
from datetime import datetime, timedelta, timezone

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AR = timezone(timedelta(hours=-3))
AHORA = datetime.now(AR)
PRON = os.path.join(RAIZ, 'data', 'pron.json')
CAP = os.path.join(RAIZ, 'data', 'fuentes', 'smn_alertas_local.json')
REG = os.path.join(RAIZ, 'data', 'registro', 'control_alertas.csv')


def leer(p):
    try:
        return json.load(open(p, encoding='utf-8'))
    except Exception:
        return {}


def t(x):
    try:
        d = datetime.fromisoformat(x)
        return d if d.tzinfo else d.replace(tzinfo=AR)
    except Exception:
        return None


def deps(a):
    if a.get('departamentos'):
        return {str(x).strip().lower() for x in a['departamentos']}
    return {z.strip().lower() for z in str(a.get('zonas') or '').replace(',', ' - ').split(' - ') if z.strip()}


def oficial(a):
    return 'COE' not in str(a.get('origen') or a.get('fuente') or '')


def clave(a):
    return ((a.get('nivel') or '')[:4], (a.get('fenomeno') or '').lower()[:6])


def solapa(a, b):
    a0, a1, b0, b1 = t(a.get('desde_iso')), t(a.get('hasta_iso')), t(b.get('desde_iso')), t(b.get('hasta_iso'))
    return bool(a0 and a1 and b0 and b1 and a0 < b1 and b0 < a1)


def main():
    P = leer(PRON)
    L = P.get('smn')
    if not isinstance(L, list):
        print('control_alertas: sin lista de alertas')
        return 0
    antes = len(L)
    # 1) vencidas
    vig = [a for a in L if not (t(a.get('hasta_iso')) and t(a.get('hasta_iso')) <= AHORA)]
    vencidas = antes - len(vig)
    # 3) lo que el canal oficial ya no trae
    C = leer(CAP)
    fresco = False
    try:
        fresco = AHORA - t(C.get('consultado_iso')) < timedelta(hours=3)
    except Exception:
        pass
    levantadas = 0
    if fresco:
        cap = C.get('alertas') or []
        nuevo = []
        for a in vig:
            if a.get('incluye_corrientes') is False or a.get('texto') or not a.get('nivel') or 'corto' in str(a.get('tipo') or '').lower():
                nuevo.append(a); continue
            sigue = any(clave(a) == clave(c) and solapa(a, c) and (deps(a) & deps(c)) for c in cap)
            if sigue:
                nuevo.append(a)
            else:
                levantadas += 1
        vig = nuevo
    # 2) repetidas
    quitar = set()
    for i, a in enumerate(vig):
        for j, b in enumerate(vig):
            if i >= j or i in quitar or j in quitar or not a.get('nivel') or not b.get('nivel'):
                continue
            if clave(a) != clave(b) or not solapa(a, b):
                continue
            da, db = deps(a), deps(b)
            if not (da and db and (da <= db or db <= da)):
                continue
            if oficial(a) != oficial(b):
                quitar.add(j if oficial(a) else i)
            elif da == db and a.get('desde_iso') == b.get('desde_iso') and a.get('hasta_iso') == b.get('hasta_iso'):
                quitar.add(j)
            else:
                dura = lambda x: (t(x['hasta_iso']) - t(x['desde_iso'])).total_seconds()
                quitar.add(j if (len(da), dura(a)) <= (len(db), dura(b)) else i)
    vig = [a for k, a in enumerate(vig) if k not in quitar]
    # 4) superposiciones que quedan (mismo departamento, horarios que se pisan)
    sol = set()
    for i, a in enumerate(vig):
        for b in vig[i + 1:]:
            if a.get('nivel') and b.get('nivel') and clave(a)[1] == clave(b)[1] and solapa(a, b):
                sol |= deps(a) & deps(b)
    cambios = vencidas + levantadas + len(quitar)
    if cambios:
        P['smn'] = vig
        with open(PRON, 'w', encoding='utf-8') as f:
            json.dump(P, f, ensure_ascii=False, indent=1)
    nueva = not os.path.exists(REG)
    with open(REG, 'a', encoding='utf-8', newline='') as f:
        w = csv.writer(f)
        if nueva:
            w.writerow(['fecha_hora', 'vigentes', 'vencidas_quitadas', 'levantadas_por_smn', 'repetidas_quitadas', 'superpuestas_en'])
        if cambios or sol:
            w.writerow([AHORA.strftime('%Y-%m-%d %H:%M'), len(vig), vencidas, levantadas, len(quitar), ', '.join(sorted(sol))])
    print('control_alertas: %d vigentes; quitadas %d vencidas, %d levantadas por el SMN, %d repetidas%s'
          % (len(vig), vencidas, levantadas, len(quitar), ('; SUPERPUESTAS en ' + ', '.join(sorted(sol))) if sol else '; sin superposiciones'))
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as e:
        print('control_alertas:', e)
        sys.exit(0)
