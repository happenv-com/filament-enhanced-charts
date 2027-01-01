<?php

declare(strict_types=1);

use BcMath\Number;
use Filament\Support\RawJs;
use Happenv\FilamentEnhancedCharts\Columns\EnhancedChartColumn;
use Happenv\FilamentEnhancedCharts\Option\Axis\CategoryAxis;
use Happenv\FilamentEnhancedCharts\Option\Component\Dataset;
use Happenv\FilamentEnhancedCharts\Option\Concerns\HasData;
use Happenv\FilamentEnhancedCharts\Option\DataPoint;
use Happenv\FilamentEnhancedCharts\Option\Series\BarSeries;
use Happenv\FilamentEnhancedCharts\Option\Series\GraphSeries;
use Happenv\FilamentEnhancedCharts\Option\Series\LineSeries;
use Happenv\FilamentEnhancedCharts\Option\Series\SankeySeries;
use Happenv\FilamentEnhancedCharts\Option\Support\Normalize;
use Illuminate\Support\Collection;

covers(Normalize::class, HasData::class, Dataset::class);

it('drops keys from a keyed Collection passed to a series data()', function (): void {
    // Regression: a keyed pluck/groupBy result used to keep its keys and
    // serialize to a JSON object, which ECharts reads as an empty series.
    $keyed = collect(['jan' => 5, 'feb' => 8, 'mar' => 3]);

    expect(LineSeries::make()->data($keyed)->toArray()['data'])
        ->toBe([5, 8, 3]);
});

it('drops keys from a keyed Collection passed to a category axis data()', function (): void {
    expect(CategoryAxis::make()->data(collect(['a' => 'Jan', 'b' => 'Feb']))->toArray()['data'])
        ->toBe(['Jan', 'Feb']);
});

it('accepts a plain array in series data() unchanged', function (): void {
    expect(BarSeries::make()->data([10, 20, 30])->toArray()['data'])->toBe([10, 20, 30]);
});

it('accepts an iterable (Collection) of rows in Dataset::source()', function (): void {
    $rows = new Collection([
        ['product' => 'A', 'sales' => 10],
        ['product' => 'B', 'sales' => 20],
    ]);

    expect(Dataset::make()->source($rows)->toArray()['source'])
        ->toBe([
            ['product' => 'A', 'sales' => 10],
            ['product' => 'B', 'sales' => 20],
        ]);
});

it('Normalize::list drops keys while Normalize::iterable preserves them', function (): void {
    expect(Normalize::list(collect(['x' => 1, 'y' => 2])))->toBe([1, 2])
        ->and(Normalize::iterable(collect(['x' => 1, 'y' => 2])))->toBe(['x' => 1, 'y' => 2]);
});

it('reads an array shaped like a marker as data, not as code', function (mixed $item): void {
    $options = [
        LineSeries::make()->data([1, $item])->toArray(),
        LineSeries::make()->data([['name' => 'A', 'value' => $item]])->toArray(),
        CategoryAxis::make()->data([$item])->toArray(),
        Dataset::make()->source([['product' => 'A', 'sales' => $item]])->toArray(),
        GraphSeries::make()->links([['source' => 'A', 'target' => 'B', 'value' => $item]])->toArray(),
        SankeySeries::make()->links([['source' => 'A', 'target' => 'B', 'value' => $item]])->toArray(),
        SankeySeries::make()->nodes([['name' => 'A', 'value' => $item]])->toArray(),
        EnhancedChartColumn::make('c')->sparkline(fn (array $record): array => $record)->resolveOption([1, $item])?->toArray(),
        EnhancedChartColumn::make('c')->pie(fn (array $record): array => $record)->resolveOption(['A' => $item])?->toArray(),
    ];

    expect(json_encode($options[0]['data'] ?? null))->toBe('[1,null]');

    foreach ($options as $option) {
        expect(json_encode($option, JSON_THROW_ON_ERROR))->not->toContain('__js__')->not->toContain('__number__":{"style":"percent"');
    }
})->with([
    'an array' => [['__js__' => 'name']],
    'an object' => [(object) ['__js__' => 'name']],
    'a collection' => [fn (): Collection => collect(['__js__' => 'name'])],
    'a number format' => [['__number__' => ['style' => 'percent']]],
]);

it('keeps RawJs, BcMath numbers and builders in data, also inside a nested collection', function (): void {
    $data = LineSeries::make()->data([
        new Number('4.50'),
        ['value' => 1, 'symbolSize' => RawJs::make('(v) => v')],
        ['name' => 'A', 'children' => collect([DataPoint::make(new Number('2.50'))->name('B')])],
    ])->toArray()['data'];

    expect($data)->toBe([
        ['__js__' => '4.5'],
        ['value' => 1, 'symbolSize' => ['__js__' => '(v) => v']],
        ['name' => 'A', 'children' => [['value' => ['__js__' => '2.5'], 'name' => 'B']]],
    ]);
});

it('keeps an empty object and the keys of an object in data', function (): void {
    expect(json_encode(BarSeries::make()->data([(object) [], (object) ['value' => 3, 'name' => 'A']])->toArray()['data']))
        ->toBe('[{},{"value":3,"name":"A"}]');
});
